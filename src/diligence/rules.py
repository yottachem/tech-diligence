"""Scoring rules for the Technical Due Diligence Scorecard.

Pure functions over plain dicts, no file access. site/static/rules.js mirrors every
public function here; both must pass tests/fixtures/rules.json.

Verdicts use the weakest link: each dimension's level is its lowest score, and the
company meets a stage only if every checked dimension meets that stage's minimum.
There is no composite score.
"""

from __future__ import annotations

DIMENSIONS = ["technology", "manufacturing", "ip", "team", "customer", "regulatory", "software"]

# Inclusive scale per dimension. Used to compare shortfalls across dimensions.
SCALES = {
    "technology": [1, 9],     # NASA TRL
    "manufacturing": [1, 10],  # DoD MRL
    "ip": [1, 5],
    "team": [1, 3],            # gap / thin / covered
    "customer": [1, 5],
    "regulatory": [0, 3],      # not identified / identified / pre-compliance tested / certified
    "software": [1, 5],
}

# Dimensions scored per item: the key in the dimension entry that holds the items.
ITEM_LISTS = {"technology": "elements", "manufacturing": "elements", "team": "capabilities", "regulatory": "standards"}

EVIDENCE = ["claimed", "internal", "independent", "field"]
TEAM_LEVELS = {"gap": 1, "thin": 2, "covered": 3}
COMPLIANCE_LEVELS = {"not_identified": 0, "identified": 1, "pretested": 2, "certified": 3}
TIERS = ["low", "medium", "high", "critical"]


# ---- gaps -------------------------------------------------------------------
def gap(current: int | None, target: int) -> int | None:
    """Target minus current; None when not yet scored."""
    return None if current is None else target - current


def gap_status(g: int | None) -> str:
    if g is None:
        return "not scored"
    if g <= 0:
        return "on target"
    if g == 1:
        return "minor gap"
    if g <= 3:
        return "moderate gap"
    return "critical gap"


def weakest(levels: list[int | None]) -> int | None:
    """Weakest link: the lowest level; None if there are none or any is unscored."""
    if not levels or any(v is None for v in levels):
        return None
    return min(levels)


# ---- evidence -----------------------------------------------------------------
def claim_only(grade: str | None) -> bool:
    """True when a score rests on a claim alone. A missing or unknown grade counts as a claim."""
    return grade not in EVIDENCE[1:]


# ---- risk scoring -------------------------------------------------------------
def rpv(probability: int | None, impact: int | None) -> int | None:
    """Risk priority value = probability x impact (each 1-5)."""
    if probability is None or impact is None:
        return None
    return probability * impact


def tier(value: int | None, thresholds: dict) -> str:
    """Map a risk priority value to a tier; 'unscored' when P or I is missing."""
    if value is None:
        return "unscored"
    if value >= thresholds["critical"]:
        return "critical"
    if value >= thresholds["high"]:
        return "high"
    if value >= thresholds["medium"]:
        return "medium"
    return "low"


# ---- dimensions -----------------------------------------------------------------
def dimension_scores(dimension: str, entry: dict | None) -> list[dict]:
    """Normalize one dimension's entry to a list of {key, level, evidence}.
    Element dimensions (technology, manufacturing) list one score per critical element;
    team lists capabilities (covered / thin / gap); regulatory lists only the standards
    that apply; the rest are a single score keyed by the dimension."""
    entry = entry or {}
    items = ITEM_LISTS.get(dimension)
    if items is None:
        return [{"key": dimension, "level": entry.get("level"), "evidence": entry.get("evidence")}]
    out = []
    for item in entry.get(items) or []:
        if dimension == "team":
            level = TEAM_LEVELS.get(item.get("coverage"))
        elif dimension == "regulatory":
            if not item.get("applies"):
                continue
            level = COMPLIANCE_LEVELS.get(item.get("status"))
        else:
            level = item.get("level")
        out.append({"key": item["key"], "level": level, "evidence": item.get("evidence")})
    return out


def check_dimension(dimension: str, entry: dict | None, minimum: int | None, role: str = "gate") -> dict:
    """One dimension against a stage minimum.
    status: met; conditions (meets, but a score it depends on is claim-only, or a shortfall
    on a dimension whose role is 'condition'); not_met (a shortfall on a 'gate' dimension);
    incomplete (no shortfall, but something unscored); not_applicable (regulatory with no
    applicable standard); not_checked (no minimum at this stage)."""
    scores = dimension_scores(dimension, entry)
    level = weakest([s["level"] for s in scores])
    unscored = [s["key"] for s in scores if s["level"] is None]
    result = {"dimension": dimension, "level": level, "minimum": minimum, "role": role, "status": None,
              "shortfall": 0, "weakest": None, "below": [], "unscored": unscored, "claim_only": []}
    if not scores:
        if dimension == "regulatory":
            result["status"] = "not_applicable"
            return result
        result["unscored"] = [dimension]
    if minimum is None:
        result["status"] = "not_checked"
        return result
    for s in scores:
        if s["level"] is None:
            continue
        g = gap(s["level"], minimum)
        if g > 0:
            result["below"].append({"key": s["key"], "level": s["level"], "gap": g, "gap_status": gap_status(g)})
            if g > result["shortfall"]:
                result["shortfall"], result["weakest"] = g, s["key"]
        elif claim_only(s["evidence"]):
            result["claim_only"].append(s["key"])
    if result["below"]:
        result["status"] = "not_met" if role == "gate" else "conditions"
    elif result["unscored"]:
        result["status"] = "incomplete"
    elif result["claim_only"]:
        result["status"] = "conditions"
    else:
        result["status"] = "met"
    return result


# ---- stage verdict --------------------------------------------------------------
def stage_minimums(ladder: dict, stage: str, overrides: dict | None = None) -> dict:
    """The minimum per dimension for a stage, with the reader's edits applied.
    An override of None removes that dimension's check."""
    out = dict(ladder["stages"][stage]["minimums"])
    out.update(overrides or {})
    return out


def _worse(a: dict, b: dict) -> bool:
    """Is shortfall a larger than b as a share of its dimension's scale? Ties keep b (earlier)."""
    ra = SCALES[a["dimension"]][1] - SCALES[a["dimension"]][0]
    rb = SCALES[b["dimension"]][1] - SCALES[b["dimension"]][0]
    return a["shortfall"] * rb > b["shortfall"] * ra


def verdict(dimensions: dict, minimums: dict, roles: dict | None = None) -> dict:
    """The stage verdict over all seven dimensions.
    verdict: not_met if any gate dimension falls short; else incomplete if anything checked
    is unscored; else conditions if any dimension is conditional; else met.
    weakest: the largest shortfall as a share of its scale, gate dimensions first."""
    checks = [check_dimension(d, (dimensions or {}).get(d), minimums.get(d), (roles or {}).get(d) or "gate")
              for d in DIMENSIONS]
    statuses = {c["status"] for c in checks}
    if "not_met" in statuses:
        v = "not_met"
    elif "incomplete" in statuses:
        v = "incomplete"
    elif "conditions" in statuses:
        v = "conditions"
    else:
        v = "met"
    short = [c for c in checks if c["shortfall"] > 0]
    pool = [c for c in short if c["role"] == "gate"] or short
    worst = None
    for c in pool:
        if worst is None or _worse(c, worst):
            worst = c
    return {
        "verdict": v,
        "weakest": None if worst is None else
        {"dimension": worst["dimension"], "key": worst["weakest"], "shortfall": worst["shortfall"]},
        "dimensions": checks,
    }


def propose_risks(result: dict, dimensions: dict | None = None) -> list[dict]:
    """Risk proposals from a verdict: one per score below the minimum, one per claim-only
    score the verdict depends on, and one per team capability flagged as key-person
    dependent (read from the entered dimensions, whatever the stage). No probability or
    impact: the reader scores them."""
    out = []
    for c in result["dimensions"]:
        for b in c["below"]:
            out.append({"dimension": c["dimension"], "key": b["key"], "reason": "shortfall", "gap": b["gap"],
                        "gap_status": b["gap_status"], "probability": None, "impact": None})
        for k in c["claim_only"]:
            out.append({"dimension": c["dimension"], "key": k, "reason": "claim_only", "gap": None,
                        "gap_status": None, "probability": None, "impact": None})
    for cap in ((dimensions or {}).get("team") or {}).get("capabilities") or []:
        if cap.get("key_person"):
            out.append({"dimension": "team", "key": cap["key"], "reason": "key_person", "gap": None,
                        "gap_status": None, "probability": None, "impact": None})
    return out
