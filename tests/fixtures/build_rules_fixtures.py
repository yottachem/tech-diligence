"""Writes tests/fixtures/rules.json. Every expected value is written by hand here,
never computed by the rules module, so the fixtures test both implementations.
Run: uv run python tests/fixtures/build_rules_fixtures.py
"""

import json
from pathlib import Path

T = {"medium": 5, "high": 10, "critical": 17}
cases = []


def case(fn, args, expect):
    cases.append({"fn": fn, "args": args, "expect": expect})


def chk(dimension, level, minimum, status, *, role="gate", shortfall=0, weakest=None, below=(), unscored=(),
        claim_only=()):
    return {"dimension": dimension, "level": level, "minimum": minimum, "role": role, "status": status,
            "shortfall": shortfall, "weakest": weakest, "below": list(below), "unscored": list(unscored),
            "claim_only": list(claim_only)}


def below(key, level, g, status):
    return {"key": key, "level": level, "gap": g, "gap_status": status}


# ---- gaps
case("gap", [None, 5], None)
case("gap", [3, 7], 4)
case("gap", [8, 6], -2)
for g, s in [(None, "not scored"), (-1, "on target"), (0, "on target"), (1, "minor gap"), (2, "moderate gap"),
             (3, "moderate gap"), (4, "critical gap")]:
    case("gap_status", [g], s)
case("weakest", [[6, 4, 7]], 4)
case("weakest", [[]], None)
case("weakest", [[6, None, 7]], None)
case("weakest", [[0]], 0)

# ---- evidence
for g, c in [("claimed", True), (None, True), ("rumor", True), ("internal", False), ("independent", False),
             ("field", False)]:
    case("claim_only", [g], c)

# ---- risk
case("rpv", [3, 4], 12)
case("rpv", [None, 4], None)
for v, t in [(None, "unscored"), (4, "low"), (5, "medium"), (9, "medium"), (10, "high"), (16, "high"),
             (17, "critical"), (25, "critical")]:
    case("tier", [v, T], t)

# ---- dimension_scores
case("dimension_scores", ["technology", {"elements": [{"key": "optics", "level": 6, "evidence": "internal"},
                                                      {"key": "cartridge"}]}],
     [{"key": "optics", "level": 6, "evidence": "internal"}, {"key": "cartridge", "level": None, "evidence": None}])
case("dimension_scores", ["technology", None], [])
case("dimension_scores", ["ip", {"level": 3, "evidence": "claimed"}], [{"key": "ip", "level": 3, "evidence": "claimed"}])
case("dimension_scores", ["software", None], [{"key": "software", "level": None, "evidence": None}])
case("dimension_scores", ["team", {"capabilities": [{"key": "optics", "coverage": "covered", "evidence": "internal"},
                                                   {"key": "process", "coverage": "gap"},
                                                   {"key": "firmware", "coverage": "thin"},
                                                   {"key": "qa"}]}],
     [{"key": "optics", "level": 3, "evidence": "internal"}, {"key": "process", "level": 1, "evidence": None},
      {"key": "firmware", "level": 2, "evidence": None}, {"key": "qa", "level": None, "evidence": None}])
case("dimension_scores", ["regulatory", {"standards": [
    {"key": "iec-61010-1", "applies": True, "status": "pretested", "evidence": "independent"},
    {"key": "iec-60601-1", "applies": False, "status": "certified"},
    {"key": "rohs", "applies": True, "status": "not_identified"},
    {"key": "iec-61326-1", "applies": True}]}],
     [{"key": "iec-61010-1", "level": 2, "evidence": "independent"}, {"key": "rohs", "level": 0, "evidence": None},
      {"key": "iec-61326-1", "level": None, "evidence": None}])

# ---- check_dimension
tech = {"elements": [{"key": "optics", "level": 7, "evidence": "independent"},
                     {"key": "cartridge", "level": 4, "evidence": "internal"},
                     {"key": "reader", "level": 5, "evidence": "claimed"}]}
case("check_dimension", ["technology", tech, 6],
     chk("technology", 4, 6, "not_met", shortfall=2, weakest="cartridge",
         below=[below("cartridge", 4, 2, "moderate gap"), below("reader", 5, 1, "minor gap")]))
case("check_dimension", ["technology", tech, 4],
     chk("technology", 4, 4, "conditions", claim_only=["reader"]))
case("check_dimension", ["technology", tech, None], chk("technology", 4, None, "not_checked"))
case("check_dimension", ["technology", {"elements": [{"key": "a", "level": 6, "evidence": "field"},
                                                     {"key": "b", "level": 6, "evidence": "internal"}]}, 6],
     chk("technology", 6, 6, "met"))
# ties: the first element in entry order is the weakest
case("check_dimension", ["manufacturing", {"elements": [{"key": "a", "level": 3}, {"key": "b", "level": 3}]}, 5],
     chk("manufacturing", 3, 5, "not_met", shortfall=2, weakest="a",
         below=[below("a", 3, 2, "moderate gap"), below("b", 3, 2, "moderate gap")]))
# a shortfall outranks an unscored element; unscored alone is incomplete
case("check_dimension", ["technology", {"elements": [{"key": "a", "level": 3}, {"key": "b"}]}, 4],
     chk("technology", None, 4, "not_met", shortfall=1, weakest="a", below=[below("a", 3, 1, "minor gap")],
         unscored=["b"]))
case("check_dimension", ["technology", {"elements": [{"key": "a", "level": 5, "evidence": "internal"}, {"key": "b"}]}, 4],
     chk("technology", None, 4, "incomplete", unscored=["b"]))
case("check_dimension", ["technology", {"elements": []}, 4], chk("technology", None, 4, "incomplete", unscored=["technology"]))
case("check_dimension", ["ip", None, 3], chk("ip", None, 3, "incomplete", unscored=["ip"]))
case("check_dimension", ["ip", {"level": 2, "evidence": "internal"}, 3],
     chk("ip", 2, 3, "not_met", shortfall=1, weakest="ip", below=[below("ip", 2, 1, "minor gap")]))
# condition role: a shortfall makes the verdict conditional, never not_met
case("check_dimension", ["regulatory", {"standards": [{"key": "iec-61010-1", "applies": True, "status": "identified",
                                                       "evidence": "internal"}]}, 2, "condition"],
     chk("regulatory", 1, 2, "conditions", role="condition", shortfall=1, weakest="iec-61010-1",
         below=[below("iec-61010-1", 1, 1, "minor gap")]))
case("check_dimension", ["regulatory", {"standards": [{"key": "iec-60601-1", "applies": False}]}, 2, "condition"],
     chk("regulatory", None, 2, "not_applicable", role="condition"))
case("check_dimension", ["team", {"capabilities": [{"key": "optics", "coverage": "covered", "evidence": "internal"},
                                                  {"key": "process", "coverage": "thin", "evidence": "internal"}]}, 3],
     chk("team", 2, 3, "not_met", shortfall=1, weakest="process", below=[below("process", 2, 1, "minor gap")]))

# ---- stage_minimums
ladder = {"stages": {"seed": {"minimums": {"technology": 4, "ip": 2}},
                     "series_a": {"minimums": {"technology": 6, "ip": 3}}}}
case("stage_minimums", [ladder, "series_a"], {"technology": 6, "ip": 3})
case("stage_minimums", [ladder, "series_a", {"ip": 2, "software": 3}], {"technology": 6, "ip": 2, "software": 3})
case("stage_minimums", [ladder, "seed", {"ip": None}], {"technology": 4, "ip": None})

# ---- verdict
# Defaults for dimensions the company entry leaves out: nothing entered reads as unscored,
# except regulatory, where no applicable standard means not applicable.
nc = {d: chk(d, None, None, "not_checked", unscored=[d]) for d in
      ["technology", "manufacturing", "ip", "team", "customer", "software"]}
nc["regulatory"] = chk("regulatory", None, None, "not_applicable")


def dims(**over):
    out = dict(nc)
    out.update(over)
    return [out[d] for d in ["technology", "manufacturing", "ip", "team", "customer", "regulatory", "software"]]


co = {
    "technology": {"elements": [{"key": "analyzer", "level": 7, "evidence": "independent"},
                                {"key": "cartridge", "level": 6, "evidence": "internal"}]},
    "manufacturing": {"elements": [{"key": "analyzer", "level": 5, "evidence": "internal"},
                                   {"key": "cartridge", "level": 3, "evidence": "internal"}]},
    "ip": {"level": 3, "evidence": "claimed"},
    "regulatory": {"standards": [{"key": "iec-61010-1", "applies": True, "status": "identified", "evidence": "internal"}]},
}
tech_ok = chk("technology", 6, 6, "met")
# manufacturing 2 short on a 1-10 scale (2/9) vs ip 1 short on 1-5 (1/4): ip is the larger share
mfg_short = chk("manufacturing", 3, 5, "not_met", shortfall=2, weakest="cartridge",
                below=[below("cartridge", 3, 2, "moderate gap")])
ip_short = chk("ip", 3, 4, "not_met", shortfall=1, weakest="ip", below=[below("ip", 3, 1, "minor gap")])
case("verdict", [co, {"technology": 6, "manufacturing": 5, "ip": 4}],
     {"verdict": "not_met", "weakest": {"dimension": "ip", "key": "ip", "shortfall": 1},
      "dimensions": dims(technology=tech_ok, manufacturing=mfg_short, ip=ip_short,
                         regulatory=chk("regulatory", 1, None, "not_checked"))})
# claim-only IP the verdict depends on: conditions
case("verdict", [co, {"technology": 6, "manufacturing": 3, "ip": 3}],
     {"verdict": "conditions", "weakest": None,
      "dimensions": dims(technology=tech_ok, manufacturing=chk("manufacturing", 3, 3, "met"),
                         ip=chk("ip", 3, 3, "conditions", claim_only=["ip"]),
                         regulatory=chk("regulatory", 1, None, "not_checked"))})
# regulatory shortfall with condition role: conditions, named as weakest only when no gate falls short
reg_short = chk("regulatory", 1, 2, "conditions", role="condition", shortfall=1, weakest="iec-61010-1",
                below=[below("iec-61010-1", 1, 1, "minor gap")])
case("verdict", [co, {"technology": 6, "manufacturing": 3, "regulatory": 2}, {"regulatory": "condition"}],
     {"verdict": "conditions", "weakest": {"dimension": "regulatory", "key": "iec-61010-1", "shortfall": 1},
      "dimensions": dims(technology=tech_ok, manufacturing=chk("manufacturing", 3, 3, "met"),
                         ip=chk("ip", 3, None, "not_checked"), regulatory=reg_short)})
case("verdict", [co, {"technology": 6, "manufacturing": 5, "regulatory": 2}, {"regulatory": "condition"}],
     {"verdict": "not_met", "weakest": {"dimension": "manufacturing", "key": "cartridge", "shortfall": 2},
      "dimensions": dims(technology=tech_ok, manufacturing=mfg_short, ip=chk("ip", 3, None, "not_checked"),
                         regulatory=reg_short)})
# something checked but unscored: incomplete
case("verdict", [co, {"technology": 6, "software": 3}],
     {"verdict": "incomplete", "weakest": None,
      "dimensions": dims(technology=tech_ok, manufacturing=chk("manufacturing", 3, None, "not_checked"),
                         ip=chk("ip", 3, None, "not_checked"), regulatory=chk("regulatory", 1, None, "not_checked"),
                         software=chk("software", None, 3, "incomplete", unscored=["software"]))})
case("verdict", [co, {"technology": 6}],
     {"verdict": "met", "weakest": None,
      "dimensions": dims(technology=tech_ok, manufacturing=chk("manufacturing", 3, None, "not_checked"),
                         ip=chk("ip", 3, None, "not_checked"), regulatory=chk("regulatory", 1, None, "not_checked"))})

# ---- propose_risks
case("propose_risks", [{"verdict": "not_met", "weakest": None, "dimensions": [
    chk("technology", 4, 6, "not_met", shortfall=2, weakest="cartridge",
        below=[below("cartridge", 4, 2, "moderate gap")], claim_only=["optics"]),
    chk("ip", 3, 3, "conditions", claim_only=["ip"]),
    chk("customer", 4, 3, "met")]}],
     [{"dimension": "technology", "key": "cartridge", "reason": "shortfall", "gap": 2, "gap_status": "moderate gap",
       "probability": None, "impact": None},
      {"dimension": "technology", "key": "optics", "reason": "claim_only", "gap": None, "gap_status": None,
       "probability": None, "impact": None},
      {"dimension": "ip", "key": "ip", "reason": "claim_only", "gap": None, "gap_status": None,
       "probability": None, "impact": None}])

# key-person dependence: one proposal per flagged team capability, even when team meets or is not checked
case("propose_risks", [{"verdict": "met", "weakest": None, "dimensions": [chk("team", 3, 2, "met")]},
                       {"team": {"capabilities": [{"key": "firmware", "coverage": "covered", "key_person": True},
                                                  {"key": "optics", "coverage": "covered", "key_person": False},
                                                  {"key": "assay", "coverage": "thin"}]}}],
     [{"dimension": "team", "key": "firmware", "reason": "key_person", "gap": None, "gap_status": None,
       "probability": None, "impact": None}])
case("propose_risks", [{"verdict": "met", "weakest": None, "dimensions": []}, {"ip": {"level": 3}}], [])

out = {"description": "Shared rule cases. The Python rules (src/diligence/rules.py) and the browser rules "
                      "(site/static/rules.js) must both pass every case. Generated by build_rules_fixtures.py; "
                      "expected values are hand-written there.",
       "cases": cases}
Path(__file__).with_name("rules.json").write_text(json.dumps(out, indent=1) + "\n")
print(f"{len(cases)} cases")
