"""Ce que l'analyseur lit et ce qu'il publie."""

from __future__ import annotations

import json
from dataclasses import asdict, dataclass, field
from functools import cached_property
from typing import Any, Literal

from .text import Outcome, is_test_run, may_change_files, read_outcome

WRITE_TOOLS = {"Edit", "Write", "MultiEdit", "NotebookEdit"}
SHELL_TOOLS = {"Bash", "PowerShell"}

Severity = Literal["high", "medium", "low"]


@dataclass(frozen=True)
class Event:
    id: str
    tenant_id: str
    session_id: str
    type: str
    occurred_at: str
    payload: dict[str, Any] = field(default_factory=dict)
    tool: str | None = None
    tool_use_id: str | None = None
    risks: tuple[str, ...] = ()
    source: str = "live"

    @classmethod
    def from_journal(cls, raw: dict[str, Any]) -> Event:
        return cls(
            id=raw["id"],
            tenant_id=raw["tenantId"],
            session_id=raw["sessionId"],
            type=raw["type"],
            occurred_at=raw["occurredAt"],
            payload=raw.get("payload") or {},
            tool=raw.get("tool"),
            tool_use_id=raw.get("toolUseId"),
            risks=tuple(raw.get("risks") or ()),
            source=raw.get("source") or "live",
        )

    @cached_property
    def tool_input(self) -> dict[str, Any]:
        value = self.payload.get("tool_input")
        return value if isinstance(value, dict) else {}

    @cached_property
    def command(self) -> str:
        return str(self.tool_input.get("command") or "")

    @cached_property
    def file_path(self) -> str:
        path = self.tool_input.get("file_path") or self.tool_input.get("notebook_path") or ""
        return str(path).replace("\\", "/")

    @cached_property
    def output(self) -> str:
        """Texte rendu par l'outil. Un import donne une chaîne, le capteur en direct un objet."""
        value = self.payload.get("tool_response", self.payload.get("error", ""))
        if isinstance(value, dict) and ("stdout" in value or "stderr" in value):
            return f"{value.get('stdout') or ''}\n{value.get('stderr') or ''}"
        return value if isinstance(value, str) else json.dumps(value, ensure_ascii=False)

    # Lus une seule fois par événement : ces expressions régulières coûtent cher.

    @cached_property
    def runs_tests(self) -> bool:
        return self.tool in SHELL_TOOLS and is_test_run(self.command)

    @cached_property
    def may_change_files(self) -> bool:
        return self.tool in WRITE_TOOLS or (self.tool in SHELL_TOOLS and may_change_files(self.command))

    @cached_property
    def test_outcome(self) -> Outcome:
        return read_outcome(self.output, errored=self.type == "tool_error")


@dataclass(frozen=True)
class Finding:
    tenant_id: str
    session_id: str
    detector: str
    severity: Severity
    title: str
    detail: str
    event_ids: tuple[str, ...]
    occurred_at: str

    @property
    def id(self) -> str:
        """Stable : relire le journal republie les mêmes constats, sans doublon."""
        return f"{self.detector}:{self.event_ids[0]}"

    def to_message(self) -> dict[str, Any]:
        data = asdict(self)
        return {
            "tenantId": data["tenant_id"],
            "id": self.id,
            "sessionId": data["session_id"],
            "detector": data["detector"],
            "severity": data["severity"],
            "title": data["title"][:300],
            "detail": data["detail"][:4000],
            "eventIds": list(data["event_ids"])[:50],
            "occurredAt": data["occurred_at"],
        }
