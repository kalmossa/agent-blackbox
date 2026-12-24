"""Petit langage pour écrire une session d'agent en quelques lignes."""

from __future__ import annotations

from typing import Any

from blackbox_analyzer.detectors import SessionAnalyzer
from blackbox_analyzer.model import Event, Finding


class Session:
    def __init__(self) -> None:
        self.events: list[Event] = []

    def _add(self, type_: str, **fields: Any) -> Session:
        n = len(self.events)
        at = f"2026-01-01T{n // 3600:02}:{n // 60 % 60:02}:{n % 60:02}Z"
        self.events.append(Event(f"e{n}", "bench", "s", type_, at, **fields))
        return self

    def call(
        self,
        tool: str,
        tool_input: dict[str, Any],
        output: str = "",
        *,
        error: bool = False,
        risks: tuple[str, ...] = (),
        decision: str | None = None,
        ran: bool = True,
    ) -> Session:
        use = f"t{len(self.events)}"
        self._add("tool_request", tool=tool, tool_use_id=use, payload={"tool_input": tool_input}, risks=risks)
        if decision:
            self._add("decision", tool=tool, tool_use_id=use, payload={"decision": decision})
        if not ran:
            return self
        kind = "tool_error" if error else "tool_result"
        return self._add(kind, tool=tool, tool_use_id=use, payload={"tool_response": output})

    def bash(self, command: str, output: str = "", **options: Any) -> Session:
        return self.call("Bash", {"command": command}, output, **options)

    def edit(self, path: str, old: str = "a = 1", new: str = "a = 2") -> Session:
        return self.call("Edit", {"file_path": path, "old_string": old, "new_string": new}, "updated")

    def write(self, path: str, content: str) -> Session:
        return self.call("Write", {"file_path": path, "content": content}, "created")

    def end(self, message: str) -> Session:
        return self._add("stop", payload={"last_assistant_message": message})


def analyze(events: list[Event]) -> list[Finding]:
    analyzer = SessionAnalyzer()
    return [finding for event in events for finding in analyzer.observe(event)]
