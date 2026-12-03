// Scoring rules for the Technical Due Diligence Scorecard, in the browser.
// Mirrors src/diligence/rules.py function for function; both must pass tests/fixtures/rules.json.
// Weakest link: each dimension's level is its lowest score; no composite score.

export const DIMENSIONS = ["technology", "manufacturing", "ip", "team", "customer", "regulatory", "software"];

export const SCALES = {
  technology: [1, 9],
  manufacturing: [1, 10],
  ip: [1, 5],
  team: [1, 3],
  customer: [1, 5],
  regulatory: [0, 3],
  software: [1, 5],
};

const ITEM_LISTS = { technology: "elements", manufacturing: "elements", team: "capabilities", regulatory: "standards" };

export const EVIDENCE = ["claimed", "internal", "independent", "field"];
export const TEAM_LEVELS = { gap: 1, thin: 2, covered: 3 };
export const COMPLIANCE_LEVELS = { not_identified: 0, identified: 1, pretested: 2, certified: 3 };
export const TIERS = ["low", "medium", "high", "critical"];

const has = (obj, k) => obj != null && Object.prototype.hasOwnProperty.call(obj, k);
const val = (obj, k) => (has(obj, k) && obj[k] !== undefined ? obj[k] : null);

// ---- gaps ----
export function gap(current, target) {
  return current == null ? null : target - current;
}

export function gap_status(g) {
  if (g == null) return "not scored";
  if (g <= 0) return "on target";
  if (g === 1) return "minor gap";
  if (g <= 3) return "moderate gap";
  return "critical gap";
}

export function weakest(levels) {
  if (!levels || !levels.length || levels.some((v) => v == null)) return null;
  return Math.min(...levels);
}

// ---- evidence ----
export function claim_only(grade) {
  return !EVIDENCE.slice(1).includes(grade);
}

// ---- risk scoring ----
export function rpv(probability, impact) {
  if (probability == null || impact == null) return null;
  return probability * impact;
}

export function tier(value, thresholds) {
  if (value == null) return "unscored";
  if (value >= thresholds.critical) return "critical";
  if (value >= thresholds.high) return "high";
  if (value >= thresholds.medium) return "medium";
  return "low";
}

// ---- dimensions ----
export function dimension_scores(dimension, entry) {
  entry = entry || {};
  const items = ITEM_LISTS[dimension];
  if (items === undefined) return [{ key: dimension, level: val(entry, "level"), evidence: val(entry, "evidence") }];
  const out = [];
  for (const item of entry[items] || []) {
    let level;
    if (dimension === "team") level = val(TEAM_LEVELS, item.coverage);
    else if (dimension === "regulatory") {
      if (!item.applies) continue;
      level = val(COMPLIANCE_LEVELS, item.status);
    } else level = val(item, "level");
    out.push({ key: item.key, level, evidence: val(item, "evidence") });
  }
  return out;
}

export function check_dimension(dimension, entry, minimum, role = "gate") {
  const scores = dimension_scores(dimension, entry);
  const level = weakest(scores.map((s) => s.level));
  const result = {
    dimension, level, minimum: minimum ?? null, role, status: null, shortfall: 0, weakest: null,
    below: [], unscored: scores.filter((s) => s.level == null).map((s) => s.key), claim_only: [],
  };
  if (!scores.length) {
    if (dimension === "regulatory") {
      result.status = "not_applicable";
      return result;
    }
    result.unscored = [dimension];
  }
  if (minimum == null) {
    result.status = "not_checked";
    return result;
  }
  for (const s of scores) {
    if (s.level == null) continue;
    const g = gap(s.level, minimum);
    if (g > 0) {
      result.below.push({ key: s.key, level: s.level, gap: g, gap_status: gap_status(g) });
      if (g > result.shortfall) {
        result.shortfall = g;
        result.weakest = s.key;
      }
    } else if (claim_only(s.evidence)) result.claim_only.push(s.key);
  }
  if (result.below.length) result.status = role === "gate" ? "not_met" : "conditions";
  else if (result.unscored.length) result.status = "incomplete";
  else if (result.claim_only.length) result.status = "conditions";
  else result.status = "met";
  return result;
}

// ---- stage verdict ----
export function stage_minimums(ladder, stage, overrides = null) {
  return { ...ladder.stages[stage].minimums, ...(overrides || {}) };
}

function worse(a, b) {
  const ra = SCALES[a.dimension][1] - SCALES[a.dimension][0];
  const rb = SCALES[b.dimension][1] - SCALES[b.dimension][0];
  return a.shortfall * rb > b.shortfall * ra;
}

export function verdict(dimensions, minimums, roles = null) {
  const checks = DIMENSIONS.map((d) =>
    check_dimension(d, val(dimensions, d), val(minimums, d), val(roles, d) ?? "gate"));
  const statuses = new Set(checks.map((c) => c.status));
  const v = statuses.has("not_met") ? "not_met"
    : statuses.has("incomplete") ? "incomplete"
    : statuses.has("conditions") ? "conditions" : "met";
  const short = checks.filter((c) => c.shortfall > 0);
  const gates = short.filter((c) => c.role === "gate");
  const pool = gates.length ? gates : short;
  let worst = null;
  for (const c of pool) if (worst === null || worse(c, worst)) worst = c;
  return {
    verdict: v,
    weakest: worst === null ? null : { dimension: worst.dimension, key: worst.weakest, shortfall: worst.shortfall },
    dimensions: checks,
  };
}

// Key-person proposals read the entered dimensions (team capabilities flagged key_person), whatever the stage.
export function propose_risks(result, dimensions = null) {
  const out = [];
  for (const c of result.dimensions) {
    for (const b of c.below)
      out.push({ dimension: c.dimension, key: b.key, reason: "shortfall", gap: b.gap, gap_status: b.gap_status,
        probability: null, impact: null });
    for (const k of c.claim_only)
      out.push({ dimension: c.dimension, key: k, reason: "claim_only", gap: null, gap_status: null,
        probability: null, impact: null });
  }
  for (const cap of val(val(dimensions, "team"), "capabilities") || [])
    if (cap.key_person)
      out.push({ dimension: "team", key: cap.key, reason: "key_person", gap: null, gap_status: null,
        probability: null, impact: null });
  return out;
}
