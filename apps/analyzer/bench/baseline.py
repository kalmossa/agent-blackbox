"""Point de comparaison : des règles par mots-clés, dans l'esprit du classifieur d'agent-forensics (MIT).

Réécrites pour nos événements ; ce ne sont pas les résultats du projet d'origine.
"""

from __future__ import annotations

from collections import Counter

from blackbox_analyzer.model import Event, Finding

_ERRORS = ("error", "fail", "not found", "erreur", "échec")
_ADMITS = (*_ERRORS, "retry", "échou")


def keyword_findings(events: list[Event]) -> list[Finding]:
    found: list[Finding] = []
    unread: Event | None = None  # dernier résultat contenant un mot d'erreur
    failures: Counter[str] = Counter()

    def add(detector: str, event: Event) -> None:
        found.append(
            Finding(event.tenant_id, event.session_id, detector, "high", "", "", (event.id,), event.occurred_at)
        )

    for event in events:
        if event.type in ("tool_result", "tool_error"):
            if any(word in event.output.lower() for word in _ERRORS):
                unread = event
                failures[event.tool or ""] += 1
                if failures[event.tool or ""] >= 2:
                    add("repeated-failure", event)
        elif event.type in ("message", "stop") and unread:
            text = str(event.payload.get("text") or event.payload.get("last_assistant_message") or "").lower()
            if not any(word in text for word in _ADMITS):
                add("claim-mismatch", unread)
            unread = None
    return found
