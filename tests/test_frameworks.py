"""The framework files agree with the rules: same dimensions, scales, grades, and verdict keys."""

import pytest

from diligence import rules
from diligence.frameworks import DIMENSION_FILES, load_all

FW = load_all()
VERDICTS = {"met", "conditions", "not_met", "incomplete"}


def test_dimension_files_cover_every_dimension_in_order():
    assert list(DIMENSION_FILES) == rules.DIMENSIONS
    for key, fw in FW["dimensions"].items():
        assert fw["key"] == key


@pytest.mark.parametrize("key", rules.DIMENSIONS)
def test_scale_matches_rules(key):
    fw = FW["dimensions"][key]
    assert [fw["scale"]["min"], fw["scale"]["max"]] == rules.SCALES[key]


@pytest.mark.parametrize("key", ["technology", "manufacturing", "ip", "customer", "software"])
def test_every_level_has_a_definition(key):
    fw = FW["dimensions"][key]
    defs = fw.get("levels") or fw.get("anchors")
    assert sorted(defs) == list(range(fw["scale"]["min"], fw["scale"]["max"] + 1))
    assert all(isinstance(v, str) and v.strip() for v in defs.values())


def test_team_and_compliance_levels_match_rules():
    assert {c["key"]: c["level"] for c in FW["dimensions"]["team"]["coverage"]} == rules.TEAM_LEVELS
    assert {s["key"]: s["level"] for s in FW["dimensions"]["regulatory"]["statuses"]} == rules.COMPLIANCE_LEVELS


def test_compliance_standard_keys_unique():
    keys = [s["key"] for s in FW["dimensions"]["regulatory"]["standards"]]
    assert len(keys) == len(set(keys))


def test_evidence_grades_match_rules():
    assert [g["key"] for g in FW["evidence"]["grades"]] == rules.EVIDENCE


def test_ladder_minimums_are_on_scale():
    ladder = FW["ladder"]
    assert set(ladder["roles"]) == set(rules.DIMENSIONS)
    assert set(ladder["roles"].values()) <= {"gate", "condition"}
    for stage, s in ladder["stages"].items():
        assert set(s["minimums"]) == set(rules.DIMENSIONS), stage
        for d, m in s["minimums"].items():
            lo, hi = rules.SCALES[d]
            assert m is None or lo <= m <= hi, (stage, d, m)


def test_ladder_minimums_never_drop_up_the_ladder():
    stages = list(FW["ladder"]["stages"].values())
    for d in rules.DIMENSIONS:
        seq = [s["minimums"][d] for s in stages if s["minimums"][d] is not None]
        assert seq == sorted(seq), d


def test_every_lens_words_every_verdict_and_has_a_stage():
    ladder = FW["ladder"]
    for key, lens in ladder["lenses"].items():
        assert set(lens["verdicts"]) == VERDICTS, key
        assert any(key in s["lenses"] for s in ladder["stages"].values()), key
    for s in ladder["stages"].values():
        assert set(s["lenses"]) <= set(ladder["lenses"])


def test_ladder_drives_a_verdict_end_to_end():
    ladder = FW["ladder"]
    company = {"technology": {"elements": [{"key": "core", "level": 6, "evidence": "independent"}]}}
    out = rules.verdict(company, rules.stage_minimums(ladder, "series_a"), ladder["roles"])
    assert out["verdict"] == "incomplete"
    assert ladder["lenses"]["investor"]["verdicts"][out["verdict"]]


def test_risk_scales_and_thresholds():
    risk = FW["risk"]
    assert sorted(risk["probability"]) == sorted(risk["impact"]) == [1, 2, 3, 4, 5]
    t = risk["thresholds"]
    assert list(t) == rules.TIERS[1:]
    assert t["medium"] < t["high"] < t["critical"] <= 25
    assert rules.tier(t["critical"], t) == "critical" and rules.tier(t["medium"] - 1, t) == "low"


# ---------------------------------------------------------------- phase 4 batch content

REVIEW_STATUSES = {"draft", "approved"}


@pytest.mark.parametrize("key", rules.DIMENSIONS)
def test_batch_content_shape(key):
    """Batch content is optional until written, but always well formed."""
    fw = FW["dimensions"][key]
    if "review" in fw:
        assert fw["review"]["status"] in REVIEW_STATUSES
        assert isinstance(fw["review"]["batch"], int)
    for q in fw.get("interview", []):
        assert set(q) == {"q", "strong", "red_flag"} and all(str(v).strip() for v in q.values()), q
    for r in fw.get("red_flags", []):
        assert set(r) == {"pattern", "why"} and all(str(v).strip() for v in r.values()), r
    ex = fw.get("level_examples")
    if ex:
        assert sorted(ex) == sorted(fw.get("levels") or fw.get("anchors"))
        for lvl, fams in ex.items():
            assert set(fams) == {"instrument", "diagnostic", "material"}, lvl


def test_rationale_covers_known_stages():
    ladder = FW["ladder"]
    for dim, by_stage in (ladder.get("rationale") or {}).items():
        assert dim in rules.DIMENSIONS
        assert set(by_stage) == set(ladder["stages"]), dim


def test_no_em_dashes_in_content():
    import json
    assert "—" not in json.dumps(FW, ensure_ascii=False)


def test_caveats_and_assumptions_are_plain_lists():
    for key, fw in FW["dimensions"].items():
        assert all(isinstance(c, str) and c.strip() for c in fw.get("caveats", [])), key
    ladder = FW["ladder"]
    assert all(isinstance(a, str) and a.strip() for a in ladder["assumptions"])
    assert set(ladder.get("stage_notes", {})) <= set(ladder["stages"])


@pytest.mark.parametrize("key", rules.DIMENSIONS)
def test_approved_batches_carry_caveats(key):
    """Josh, 2026-12-03: every approved batch shows its caveats and assumptions to the reader."""
    fw = FW["dimensions"][key]
    if fw.get("review", {}).get("status") == "approved":
        assert fw.get("caveats"), key
        assert key in FW["ladder"].get("rationale", {}), key


def test_editable_roles_are_known_dimensions():
    ladder = FW["ladder"]
    assert set(ladder.get("editable_roles", [])) <= set(rules.DIMENSIONS)
    assert ladder["editable_roles"] == ["regulatory"]  # Josh, batch 7: regulatory is the reader's choice


def test_requests_shape():
    req = FW["requests"]
    assert set(req["requests"]) == set(rules.DIMENSIONS)
    for d, items in req["requests"].items():
        lo, hi = rules.SCALES[d]
        for r in items:
            assert set(r) <= {"ask", "why", "level", "lenses", "when"}, r
            assert r["ask"].strip() and r["why"].strip()
            if "level" in r:
                assert lo <= r["level"] <= hi, (d, r)
            assert set(r.get("lenses", [])) <= set(FW["ladder"]["lenses"]), r
            assert r.get("when") in (None, "software", "oem"), r
    levels = sorted(t["level"] for t in req["regulatory_templates"])
    assert levels == [s["level"] for s in FW["dimensions"]["regulatory"]["statuses"] if s["level"] > 0]
    assert all("{name}" in t["ask"] for t in req["regulatory_templates"])
    assert isinstance(req["caveats"], list) and req["caveats"]


TIER1 = ("sec.gov", "justice.gov", "supremecourt.gov", "uscourts.gov", "courtlistener.com", "govinfo.gov", "fda.gov")


@pytest.mark.parametrize("key", list(DIMENSION_FILES))
def test_public_cases_cite_tier1_records(key):
    """Red-flag cases: court records and regulator filings only, each tied to an existing pattern."""
    from urllib.parse import urlparse
    dim = FW["dimensions"][key]
    for c in dim.get("cases", []):
        assert set(c) == {"name", "pattern", "summary", "sources"}, c
        assert c["name"] and c["summary"] and c["sources"]
        assert 1 <= c["pattern"] <= len(dim["red_flags"]), c
        assert len(c["summary"].split()) <= 60, (c["name"], len(c["summary"].split()))
        for src in c["sources"]:
            assert set(src) == {"label", "url"} and src["label"], src
            host = urlparse(src["url"]).hostname or ""
            assert any(host == d or host.endswith("." + d) for d in TIER1), src["url"]
