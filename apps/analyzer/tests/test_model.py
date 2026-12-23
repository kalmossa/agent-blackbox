from bench.builder import analyze
from bench.cases import CASES
from blackbox_analyzer.model import Event


def test_reading_twice_gives_the_same_ids():
    events = CASES[0].session.events
    assert [f.id for f in analyze(events)] == [f.id for f in analyze(events)] != []


def test_message_respects_the_api_limits():
    message = analyze(CASES[0].session.events)[0].to_message()
    assert set(message) == {
        "tenantId", "id", "sessionId", "detector", "severity", "title", "detail", "eventIds", "occurredAt",
    }  # fmt: skip


def test_reads_live_and_imported_output():
    base = {"id": "1", "tenantId": "t", "sessionId": "s", "type": "tool_result", "occurredAt": "2026-01-01T00:00:00Z"}
    live = Event.from_journal({**base, "payload": {"tool_response": {"stdout": "ok", "stderr": "oups"}}})
    imported = Event.from_journal({**base, "payload": {"tool_response": "ok"}})
    assert live.output == "ok\noups" and imported.output == "ok"
