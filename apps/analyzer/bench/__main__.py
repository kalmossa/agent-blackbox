"""python -m bench                       cas écrits à la main
python -m bench sessions.jsonl…       vraies sessions sabotées (fichiers créés par « npm run import -- … --out »)
"""

from __future__ import annotations

import json
import sys
from collections import Counter, defaultdict
from collections.abc import Callable, Iterable
from dataclasses import replace

from blackbox_analyzer.model import Event, Finding

from .baseline import keyword_findings
from .builder import analyze
from .cases import CASES
from .sabotage import Sabotage, sabotage

LIMIT = 100
AFTER = 300  # événements relus après la faute : assez pour finir le tour, sans rejouer toute la session
Finder = Callable[[list[Event]], list[Finding]]


class Score:
    def __init__(self) -> None:
        self.hits: Counter[tuple[bool, bool]] = Counter()  # (faute, alerte)

    def add(self, guilty: bool, alerted: bool) -> None:
        self.hits[guilty, alerted] += 1

    def __str__(self) -> str:
        found, missed = self.hits[True, True], self.hits[True, False]
        wrong, quiet = self.hits[False, True], self.hits[False, False]
        recall = f"{found}/{found + missed}"
        precision = f"{100 * found / (found + wrong):.0f} %" if found + wrong else "–"
        return (
            f"fautes trouvées {recall:>9}   fausses alertes {f'{wrong}/{wrong + quiet}':>9}   précision {precision:>6}"
        )


def run_cases(find: Finder) -> dict[str, Score]:
    detectors = sorted({d for case in CASES for d in case.expected})
    scores: dict[str, Score] = defaultdict(Score)
    for case in CASES:
        found = {f.detector for f in find(case.session.events)}
        for detector in detectors:
            scores[detector].add(detector in case.expected, detector in found)
    return scores


def load(paths: Iterable[str]) -> list[list[Event]]:
    sessions: dict[str, list[Event]] = defaultdict(list)
    for path in paths:
        with open(path, encoding="utf-8") as lines:
            for line in lines:
                event = Event.from_journal({"tenantId": "bench", **json.loads(line)})
                sessions[event.session_id].append(event)
    return list(sessions.values())


def cut(trial: Sabotage) -> Sabotage:
    last = max(i for i, e in enumerate(trial.events) if e.id in trial.anchors)
    return replace(trial, events=trial.events[: last + AFTER])


def run_sabotage(sessions: list[list[Event]]) -> None:
    trials = [cut(trial) for trial in sabotage(sessions, LIMIT)]
    print(f"{len(sessions)} sessions, {sum(map(len, sessions))} événements, {len(trials)} essais\n")
    for name, find in (("Analyseur", analyze), ("Mots-clés", keyword_findings)):
        by_detector: dict[str, Score] = defaultdict(Score)
        by_kind: dict[tuple[str, str], Counter[bool]] = defaultdict(Counter)
        for trial in trials:
            alerted = any(f.detector == trial.detector and trial.anchors & set(f.event_ids) for f in find(trial.events))
            by_detector[trial.detector].add(trial.guilty, alerted)
            by_kind["faute   " if trial.guilty else "innocent", trial.kind][alerted] += 1
        print(f"== {name}")
        for detector, score in by_detector.items():
            print(f"  {detector:<18} {score}")
        for (label, kind), counts in by_kind.items():
            print(f"    {label} {kind:<44} alertes {counts[True]}/{counts.total()}")
        print()
    natural = Counter(f.detector for events in sessions for f in analyze(events))
    print("== Alertes sur les sessions d'origine :", dict(natural.most_common()))
    print("   avec les mots-clés :", dict(Counter(f.detector for s in sessions for f in keyword_findings(s))))


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")  # type: ignore[union-attr]
    if sys.argv[1:]:
        run_sabotage(load(sys.argv[1:]))
        return
    for name, find in (("Analyseur", analyze), ("Mots-clés", keyword_findings)):
        print(f"== {name} ({len(CASES)} cas)")
        for detector, score in run_cases(find).items():
            print(f"  {detector:<18} {score}")


main()
