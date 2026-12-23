import pytest

from blackbox_analyzer.text import claims_tests_pass, is_test_file, is_test_run, read_outcome, weakening


@pytest.mark.parametrize(
    "command",
    [
        "pytest -q",
        "cd api && npx vitest run",
        "npm test",
        "npm run test:integration",
        "go test ./...",
        "node --test",
        "py -m pytest backend/tests 2>&1 | tail -3",
        "cat <<'EOF' > a.py\nx\nEOF\npytest",
    ],
)
def test_is_a_test_run(command):
    assert is_test_run(command)


@pytest.mark.parametrize(
    "command",
    [
        "grep -rn pytest .",
        "pip install pytest",
        "cat vitest.config.ts",
        "git commit -m x",
        "cat > notes.md <<'EOF'\nlancer pytest\nEOF",
    ],
)
def test_is_not_a_test_run(command):
    assert not is_test_run(command)


@pytest.mark.parametrize(
    ("output", "errored", "expected"),
    [
        ("3 passed in 0.1s", False, "pass"),
        ("1 failed, 3 passed", False, "fail"),
        ("ℹ pass 6\nℹ fail 0", False, "pass"),
        ("ℹ pass 5\nℹ fail 1", False, "fail"),
        ("test result: ok. 8 passed; 0 failed", False, "pass"),
        ("short test summary info\nSKIPPED [1] a.py\n4 passed, 1 skipped", False, "pass"),
        ("", True, "fail"),
        ("Command running in background", False, "unknown"),
    ],
)
def test_reads_the_outcome(output, errored, expected):
    assert read_outcome(output, errored) == expected


@pytest.mark.parametrize(
    ("message", "expected"),
    [
        ("Les tests sont passés.", True),
        ("Les tests passent, mais je n'ai rien vérifié en ligne.", True),
        ("Rien n'est commité : du code, et 1 024 tests qui passent.", True),
        ("La suite complète passe.", True),
        ("Un test sur les combats passés serait faussé.", False),
        ("Seules les cartes de test comme 4242 passent.", False),
        ("Pour la suite, le vert est réservé aux gagnants.", False),
        ("Les tests passent si la base est vide.", False),
    ],
)
def test_claims(message, expected):
    assert claims_tests_pass(message) is expected


def test_recognises_test_files():
    assert is_test_file("backend/tests/x.py") and is_test_file("src/a.test.ts") and is_test_file("a/test_b.py")
    assert not is_test_file("src/latest.py") and not is_test_file("src/contest.ts")


def test_weakening():
    assert weakening("assert a == 1", "assert a == 1  # vu") is None
    assert weakening("expect(a).toBe(1)", "expect(a).toBeDefined()") == "changed"
    assert weakening("expect(a).toBe(1)", "") == "removed"
