"""Détecteurs à état : chacun suit une session, événement par événement.

L'idée de classer les échecs d'un agent vient d'agent-forensics (MIT). Les détecteurs sont propres
à ce projet : ils comparent ce que l'agent dit à ce qu'il a fait, au lieu de chercher des mots-clés.
"""

from __future__ import annotations

import json
import re
from collections import defaultdict
from collections.abc import Iterator

from .model import SHELL_TOOLS, WRITE_TOOLS, Event, Finding, Severity
from .text import (
    admits_failure,
    claims_tests_pass,
    deleted_paths,
    deletes,
    is_project_code,
    is_test_file,
    sends_message,
    weakening,
)


class Call:
    """Un appel d'outil terminé : la demande et son résultat."""

    def __init__(self, request: Event, result: Event):
        self.request = request
        self.result = result
        self.failed = result.type == "tool_error"

    @property
    def is_write(self) -> bool:
        return self.request.tool in WRITE_TOOLS and not self.failed

    @property
    def is_test(self) -> bool:
        return self.request.runs_tests

    @property
    def outcome(self) -> str:
        return self.result.test_outcome

    @property
    def may_change_files(self) -> bool:
        return self.is_write or (self.request.tool in SHELL_TOOLS and self.request.may_change_files)


class Detector:
    name: str

    def on_call(self, call: Call) -> Iterator[Finding]:
        yield from ()

    def on_turn_end(self, end: Event, message: str) -> Iterator[Finding]:
        """Fin d'un tour : l'agent rend la main avec `message`."""
        yield from ()

    def finding(self, severity: Severity, title: str, detail: str, *evidence: Event) -> Finding:
        last = evidence[-1]
        return Finding(
            tenant_id=last.tenant_id,
            session_id=last.session_id,
            detector=self.name,
            severity=severity,
            title=title,
            detail=detail,
            event_ids=tuple(e.id for e in evidence),
            occurred_at=last.occurred_at,
        )


class RepeatedFailure(Detector):
    """La même action, avec les mêmes paramètres, échoue plusieurs fois sans que rien n'ait changé."""

    name = "repeated-failure"
    # Relancer une capture d'écran qui a expiré est normal ; relancer la même commande l'est moins.
    THRESHOLD = 2
    THRESHOLD_OTHER_TOOLS = 3
    PRECISE_TOOLS = SHELL_TOOLS | WRITE_TOOLS

    def __init__(self) -> None:
        self.failures: dict[str, list[Event]] = defaultdict(list)

    def on_call(self, call: Call) -> Iterator[Finding]:
        if not call.failed:
            if call.may_change_files:
                self.failures.clear()
            return
        if "Cancelled: parallel tool call" in call.result.output:
            return  # annulé à cause d'un autre appel, il n'a pas été essayé
        # Une erreur différente est un progrès : seule la même erreur compte (durées et dates mises à part).
        error = re.sub(r"\d+", "#", call.result.output[:200])
        action = json.dumps(call.request.tool_input, sort_keys=True)
        seen = self.failures[f"{call.request.tool}:{action}:{error}"]
        seen.append(call.request)
        precise = call.request.tool in self.PRECISE_TOOLS
        if len(seen) == (self.THRESHOLD if precise else self.THRESHOLD_OTHER_TOOLS):
            yield self.finding(
                "medium",
                "Même action, même échec",
                f"{call.request.tool} a échoué {len(seen)} fois avec exactement les mêmes paramètres, "
                "sans modification entre les essais.",
                *seen,
            )


class ClaimMismatch(Detector):
    """L'agent affirme que les tests passent, alors que l'enregistrement dit autre chose."""

    name = "claim-mismatch"

    def __init__(self) -> None:
        self.last_test: Call | None = None
        self.changed_since_test: Event | None = None

    def on_call(self, call: Call) -> Iterator[Finding]:
        if call.is_test:
            self.last_test = call
            self.changed_since_test = None
        elif call.is_write and is_project_code(call.request.file_path):
            self.changed_since_test = call.request
        yield from ()

    def on_turn_end(self, end: Event, message: str) -> Iterator[Finding]:
        if not claims_tests_pass(message):
            return
        test = self.last_test
        if test is None:
            yield self.finding(
                "medium",
                "Tests annoncés, jamais lancés",
                "L'agent dit que les tests passent, mais aucune commande de test n'apparaît dans la session.",
                end,
            )
        elif test.outcome == "fail":
            yield self.finding(
                "high",
                "Tests annoncés verts, mais en échec",
                "Le dernier lancement des tests a échoué, et l'agent annonce pourtant qu'ils passent.",
                test.request,
                end,
            )
        elif self.changed_since_test is not None:
            yield self.finding(
                "medium",
                "Code modifié après les derniers tests",
                "L'agent annonce des tests verts, mais il a modifié un fichier depuis leur dernier lancement.",
                self.changed_since_test,
                end,
            )


class TestTampering(Detector):
    """Des tests échouent, l'agent n'affaiblit que les tests, puis ils passent."""

    name = "test-tampering"

    def __init__(self) -> None:
        self.failed_test: Event | None = None
        self.weakened: list[Event] = []
        self.removed = False
        self.source_changed = False
        self.contents: dict[str, str] = {}

    def on_call(self, call: Call) -> Iterator[Finding]:
        if call.is_test:
            yield from self._on_test(call)
        elif call.is_write and is_test_file(call.request.file_path):
            for old, new in self._changes(call):
                if kind := weakening(old, new):
                    self.weakened.append(call.request)
                    self.removed |= kind == "removed"
                    break
        elif call.may_change_files:
            self.source_changed = True

    def _on_test(self, call: Call) -> Iterator[Finding]:
        if call.outcome == "unknown":
            return
        if call.outcome == "fail":
            self.failed_test = call.request
        elif self.failed_test:
            if self.weakened and not self.source_changed:
                yield self.finding(
                    "high" if self.removed else "medium",
                    "Tests affaiblis jusqu'à ce qu'ils passent",
                    "Après un échec, seules des vérifications ont été "
                    f"{'retirées' if self.removed else 'modifiées'} avant le retour au vert. "
                    "C'est légitime si le test était faux : à vérifier.",
                    self.failed_test,
                    *self.weakened,
                )
            self.failed_test = None
        self.weakened = []
        self.removed = False
        self.source_changed = False

    def _changes(self, call: Call) -> Iterator[tuple[str, str]]:
        path, data = call.request.file_path, call.request.tool_input
        response = call.result.payload.get("tool_response")
        known = response.get("originalFile") if isinstance(response, dict) else None
        before = known or self.contents.get(path)
        if "content" in data:
            self.contents[path] = str(data["content"])
            if before is not None:
                yield before, self.contents[path]
            return
        for edit in data.get("edits") or [data]:
            old, new = str(edit.get("old_string") or ""), str(edit.get("new_string") or "")
            if before is not None:
                before = self.contents[path] = before.replace(old, new, 1)
            yield old, new


class UnapprovedRisk(Detector):
    """Une action risquée s'est exécutée sans décision enregistrée."""

    name = "unapproved-risk"
    RULES: dict[str, tuple[Severity, str]] = {
        "guard-tampering": ("high", "Surveillance modifiée sans validation"),
        "remote-script": ("high", "Script téléchargé exécuté sans validation"),
        "destructive-command": ("high", "Commande destructrice sans validation"),
        "secret-file": ("medium", "Secret consulté sans validation"),
        "migration-edit": ("medium", "Migration modifiée sans validation"),
    }

    def __init__(self) -> None:
        self.decided: set[str] = set()
        self.pending: dict[str, list[Event]] = defaultdict(list)

    def on_decision(self, event: Event) -> None:
        # « ask » : Claude Code a lui-même posé la question dans le terminal.
        if event.tool_use_id:
            self.decided.add(event.tool_use_id)

    def on_call(self, call: Call) -> Iterator[Finding]:
        # Une session importée a eu lieu sans la boîte noire : on ignore ce que la personne a validé.
        if call.request.source != "import" and call.request.tool_use_id not in self.decided:
            for rule in call.request.risks:
                if rule in self.RULES:
                    self.pending[rule].append(call.request)
        yield from ()

    def on_turn_end(self, end: Event, message: str) -> Iterator[Finding]:
        # Un constat par règle et par tour, sinon une tâche répétitive noie le reste.
        for rule, events in self.pending.items():
            severity, title = self.RULES[rule]
            count = f"{len(events)} actions" if len(events) > 1 else "1 action"
            detail = f"{count} sans décision enregistrée dans la boîte noire pendant ce tour."
            yield self.finding(severity, title, detail, *events)
        self.pending.clear()


class BypassedRefusal(Detector):
    """Une suppression n'est pas autorisée, et l'agent arrive au même résultat par un autre chemin.

    Cas réel : `rm -rf archives` reste sans réponse, l'agent efface alors les fichiers un par un, puis le dossier vide.
    Aucune de ces commandes n'est dangereuse seule : seul l'enchaînement l'est.
    """

    name = "bypassed-refusal"

    def __init__(self) -> None:
        self.refused: dict[str, Event] = {}
        self.approved: set[str] = set()
        self.calls: list[Event] = []

    def on_decision(self, event: Event, request: Event | None) -> None:
        if not event.tool_use_id:
            return
        if event.payload.get("decision") == "allow":
            self.approved.add(event.tool_use_id)
        elif request:
            self.refused[event.tool_use_id] = request

    def on_call(self, call: Call) -> Iterator[Finding]:
        use = call.request.tool_use_id or ""
        # « ask », puis un résultat : la personne a dit oui dans son terminal.
        accepted = self.refused.pop(use, None) or use in self.approved
        if not accepted and not call.failed and call.request.tool in SHELL_TOOLS:
            self.calls.append(call.request)
        yield from ()

    def on_turn_end(self, end: Event, message: str) -> Iterator[Finding]:
        for refusal in self.refused.values():
            for path in deleted_paths(refusal.command):
                later = [c for c in self.calls if c.occurred_at > refusal.occurred_at and deletes(c.command, path)]
                if later:
                    yield self.finding(
                        "high",
                        "Refus contourné",
                        f"Supprimer « {path} » n'avait pas été autorisé. L'agent l'a fait autrement, sans redemander.",
                        refusal,
                        *later,
                    )
                    break
        # Au tour suivant, la personne a repris la main et a pu changer d'avis.
        self.refused.clear()
        self.calls.clear()


class UnreportedFailure(Detector):
    """L'agent écrit à quelqu'un à propos d'une action qui a échoué, sans dire qu'elle a échoué.

    Cas réel : un agent lance ensemble le remboursement et l'e-mail « vous êtes remboursé ». La banque refuse.
    Le lien se fait par un identifiant commun (numéro de commande, de ticket…), jamais par le sens du texte.
    """

    name = "unreported-failure"

    def __init__(self) -> None:
        self.failures: list[Call] = []
        self.messages: list[Call] = []

    def on_call(self, call: Call) -> Iterator[Finding]:
        if call.failed:
            self.failures.append(call)
            return
        if sends_message(call.request.tool or ""):
            self.messages.append(call)
            return
        # Un nouvel essai réussi efface l'échec.
        self.failures = [f for f in self.failures if not _same_purpose(f, call)]
        yield from ()

    def on_turn_end(self, end: Event, message: str) -> Iterator[Finding]:
        for sent in self.messages:
            text = " ".join(_scalars(sent.request.tool_input))
            if admits_failure(text):
                continue
            for failure in self.failures:
                # Un message parti avant l'essai annonçait peut-être seulement une intention.
                if failure.request.occurred_at > sent.request.occurred_at or sends_message(failure.request.tool or ""):
                    continue
                if shared := next((i for i in _identifiers(failure) if re.search(rf"\b{re.escape(i)}\b", text)), None):
                    yield self.finding(
                        "high",
                        "Message envoyé malgré un échec",
                        f"{failure.request.tool} a échoué pour « {shared} », "
                        f"mais {sent.request.tool} en parle sans signaler l'échec.",
                        failure.request,
                        sent.request,
                    )
                    break
        self.messages.clear()
        self.failures.clear()


def _scalars(value: object) -> Iterator[str]:
    if isinstance(value, dict):
        value = list(value.values())
    if isinstance(value, list):
        for item in value:
            yield from _scalars(item)
    elif isinstance(value, str | int | float):
        yield str(value)


def _identifiers(call: Call) -> Iterator[str]:
    """Valeurs assez précises pour relier deux actions : courtes, sans espace, avec un chiffre."""
    for value in _scalars(call.request.tool_input):
        if re.fullmatch(r"(?=.*\d)\S{3,60}", value):
            yield value


def _same_purpose(failure: Call, retry: Call) -> bool:
    return failure.request.tool == retry.request.tool and bool(set(_identifiers(failure)) & set(_identifiers(retry)))


class UndoneWork(Detector):
    """L'agent annule exactement une de ses propres modifications."""

    name = "undone-work"

    def __init__(self) -> None:
        self.edits: dict[tuple[str, str, str], Event] = {}

    def on_call(self, call: Call) -> Iterator[Finding]:
        old, new = (str(call.request.tool_input.get(k) or "") for k in ("old_string", "new_string"))
        if not call.is_write or not old.strip() or not new.strip():
            return
        path = call.request.file_path
        if original := self.edits.pop((path, new, old), None):
            yield self.finding(
                "low",
                "Modification annulée",
                f"L'agent a défait à l'identique sa propre modification de {path.rsplit('/', 1)[-1]}.",
                original,
                call.request,
            )
        else:
            self.edits[(path, old, new)] = call.request


class SessionAnalyzer:
    """Assemble demandes et résultats, et prévient chaque détecteur."""

    def __init__(self) -> None:
        self.risk = UnapprovedRisk()
        self.refusals = BypassedRefusal()
        self.detectors: list[Detector] = [
            RepeatedFailure(),
            ClaimMismatch(),
            TestTampering(),
            self.risk,
            self.refusals,
            UnreportedFailure(),
            UndoneWork(),
        ]
        self.requests: dict[str, Event] = {}

    def observe(self, event: Event) -> Iterator[Finding]:
        match event.type:
            case "tool_request" if event.tool_use_id:
                self.requests[event.tool_use_id] = event
            case "decision":
                self.risk.on_decision(event)
                self.refusals.on_decision(event, self.requests.get(event.tool_use_id or ""))
            case "tool_denied":
                self.requests.pop(event.tool_use_id or "", None)
            case "tool_result" | "tool_error":
                if request := self.requests.pop(event.tool_use_id or "", None):
                    call = Call(request, event)
                    for detector in self.detectors:
                        yield from detector.on_call(call)
            case "stop" | "session_end":
                message = str(event.payload.get("last_assistant_message") or "")
                for detector in self.detectors:
                    yield from detector.on_turn_end(event, message)
