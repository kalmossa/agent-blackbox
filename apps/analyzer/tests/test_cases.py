import pytest

from bench.builder import analyze
from bench.cases import CASES


@pytest.mark.parametrize("case", CASES, ids=lambda c: c.name)
def test_case(case):
    assert {f.detector for f in analyze(case.session.events)} == case.expected
