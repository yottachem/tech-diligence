"""Worked examples (phase 8): fictional, labeled, and consistent with the one canonical Quillfield dataset."""

import os
import re
from pathlib import Path

import pytest
import yaml

from diligence.frameworks import load, load_examples

EX = load_examples()
FUNDING = load("funding.yaml")
# Operating Cadence holds the canonical Quillfield dataset. It is private and local, so the check runs only where
# it is present (TD_CADENCE_DEMO overrides the path).
CADENCE = Path(os.environ.get("TD_CADENCE_DEMO", Path.home() / "code/operating-cadence/demo"))
_TERMS = Path(__file__).with_name(".private-terms")  # local, git-excluded; see test_specs.py
OFF_LIMITS = re.compile("|".join(_TERMS.read_text().split()), re.I) if _TERMS.exists() else None


def test_examples_are_fictional_and_labeled():
    for e in EX:
        assert e["fictional"] is True, e["id"]
        assert e["state"]["company"] == f'{e["name"]} (fictional)'
        assert e["state"]["lens"] == e["lens"] and e["state"]["stage"] == e["stage"]
        assert e["summary"] and e["product"] and e["shows"]


def test_no_em_dashes_or_off_limits_subjects():
    for e in EX:
        text = yaml.safe_dump(e, allow_unicode=True)
        assert "—" not in text, e["id"]
        assert OFF_LIMITS is None or not OFF_LIMITS.search(text), e["id"]


def test_funding_keys_match_the_funding_map():
    for e in EX:
        f = e["state"]["funding"]
        assert set(f["domains"]) <= set(FUNDING["domains"]), e["id"]
        assert f["state"] in FUNDING["states"] or f["state"] == "", e["id"]


def test_quillfield_carries_its_cadence_values():
    q = next(e for e in EX if e["id"] == "quillfield")
    trl = {el["name"]: el["trl"] for el in q["state"]["elements"]}
    for name, c in q["carried"].items():
        if name != "risks":
            assert trl[name] == c["trl"], name


@pytest.mark.skipif(not CADENCE.is_dir(), reason="Operating Cadence demo not present")
def test_quillfield_matches_the_cadence_dataset():
    q = next(e for e in EX if e["id"] == "quillfield")
    assert yaml.safe_load((CADENCE / "cadence.yaml").read_text())["org"] == q["name"]
    for name, c in q["carried"].items():
        if name == "risks":
            for rid, (p, i) in c.items():
                r = yaml.safe_load((CADENCE / "risks" / f"{rid}.yaml").read_text())
                assert (r["probability"], r["impact"]) == (p, i), rid
        else:
            a = yaml.safe_load((CADENCE / "assessments" / f'{c["from"]}.yaml').read_text())
            assert a["current"] == c["trl"], name
    # carried risks show up with the same P and I in the example
    scores = {u["title"]: (u["p"], u["i"]) for u in q["state"]["user_risks"]}
    for rid in ("RSK-003", "RSK-004"):
        r = yaml.safe_load((CADENCE / "risks" / f"{rid}.yaml").read_text())
        assert scores[r["title"]] == tuple(q["carried"]["risks"][rid]), rid
    rs = q["state"]["risk_scores"]
    assert (rs["technology|#2|shortfall"]["p"], rs["technology|#2|shortfall"]["i"]) == tuple(q["carried"]["risks"]["RSK-001"])
    assert (rs["manufacturing|#6|claim_only"]["p"], rs["manufacturing|#6|claim_only"]["i"]) == tuple(q["carried"]["risks"]["RSK-002"])
