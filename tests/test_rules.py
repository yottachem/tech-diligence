import json
import re
from pathlib import Path

import pytest

from diligence import rules

ROOT = Path(__file__).parents[1]
CASES = json.loads((ROOT / "tests" / "fixtures" / "rules.json").read_text())["cases"]


@pytest.mark.parametrize("case", CASES, ids=[f"{i:02d}-{c['fn']}" for i, c in enumerate(CASES)])
def test_rule_case(case):
    assert getattr(rules, case["fn"])(*case["args"]) == case["expect"]


def _public():
    return {n for n, f in vars(rules).items()
            if callable(f) and not n.startswith("_") and getattr(f, "__module__", None) == rules.__name__}


def test_every_rule_function_has_a_case():
    assert _public() <= {c["fn"] for c in CASES}


def test_browser_module_exports_every_rule():
    """rules.js mirrors rules.py; node --test "tests/js/*.test.mjs" runs the same fixtures against it."""
    js = (ROOT / "site" / "static" / "rules.js").read_text()
    exported = set(re.findall(r"^export function (\w+)", js, re.M))
    assert _public() <= exported, _public() - exported


def test_browser_module_shares_the_constants():
    js = (ROOT / "site" / "static" / "rules.js").read_text()
    for name in ("DIMENSIONS", "EVIDENCE", "TIERS"):
        assert json.dumps(getattr(rules, name), separators=(",", ":")) in js.replace("'", '"').replace(", ", ","), name
