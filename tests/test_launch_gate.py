"""Launch gate (phase 9). Runs only with LAUNCH_GATE=1:

    LAUNCH_GATE=1 uv run pytest tests/test_launch_gate.py

Fails while any framework is draft or carries `verify: true`, or while the last linkcheck is stale,
missed a cited URL, or has failures. Blocked hosts (401/403/429/999) are listed for a hand check, not failed.
Failures listed in data/linkcheck-allow.yaml pass until their `until` date.
"""
import json
import os
import sys
from datetime import date
from pathlib import Path

import pytest
import yaml

ROOT = Path(__file__).resolve().parent.parent
FW_DIR = ROOT / "src" / "diligence" / "frameworks"
pytestmark = pytest.mark.skipif(os.environ.get("LAUNCH_GATE") != "1", reason="launch gate: set LAUNCH_GATE=1")
FILES = sorted(p for p in FW_DIR.rglob("*.yaml"))
MAX_AGE_DAYS = 14


def _find(node, key, path=""):
    if isinstance(node, dict):
        for k, v in node.items():
            here = f"{path}.{k}" if path else str(k)
            if k == key:
                yield here, v
            yield from _find(v, key, here)
    elif isinstance(node, list):
        for i, v in enumerate(node):
            yield from _find(v, key, f"{path}[{i}]")


@pytest.mark.parametrize("f", FILES, ids=lambda f: str(f.relative_to(FW_DIR)))
def test_no_verify_flags(f):
    flagged = [p for p, v in _find(yaml.safe_load(f.read_text()), "verify") if v]
    assert not flagged, f"open verify flags: {flagged}"


@pytest.mark.parametrize("f", FILES, ids=lambda f: str(f.relative_to(FW_DIR)))
def test_every_status_approved(f):
    open_ = [(p, v) for p, v in _find(yaml.safe_load(f.read_text()), "status")
             if isinstance(v, str) and v in {"draft", "pending", "review", "in_review"}]
    assert not open_, f"not approved: {open_}"


def test_linkcheck_current_and_clean():
    sys.path.insert(0, str(ROOT / "tools"))
    import linkcheck

    res = json.loads((ROOT / "data" / "linkcheck.json").read_text())
    age = (date.today() - date.fromisoformat(res["checked"])).days
    assert age <= MAX_AGE_DAYS, f"linkcheck is {age} days old; run tools/linkcheck.py"
    missing = sorted(set(linkcheck.urls()) - set(res["urls"]))
    assert not missing, f"URLs cited since the last linkcheck: {missing}"
    allow = yaml.safe_load((ROOT / "data" / "linkcheck-allow.yaml").read_text())["allow"]
    for a in allow:
        assert a.get("reason") and a.get("read"), a
    live = {a["url"] for a in allow if a["until"] >= date.today()}
    failed = [r for r in res["failed"] if r["url"] not in live]
    assert not failed, "\n".join(f"{r['status']} {r['url']}" for r in failed)
