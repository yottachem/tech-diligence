// The scorer's state, turned into what rules.js reads. No DOM here, so node tests can run it
// (tests/js/model.test.mjs). Scoring itself lives only in rules.js.
import { DIMENSIONS, verdict, stage_minimums, propose_risks, rpv, tier } from "./rules.js";

// Regulatory is scored with the rest but shown last (inception plan: never a headline).
export const DISPLAY_ORDER = ["technology", "manufacturing", "ip", "team", "customer", "software", "regulatory"];
export const RUBRIC_DIMENSIONS = ["ip", "customer", "software"];

export function emptyState(ladder) {
  const lens = "investor";
  return {
    company: "", lens, stage: stagesFor(ladder, lens)[1] ?? stagesFor(ladder, lens)[0],
    overrides: {},           // {stage: {dimension: minimum}}
    roles: {},               // {dimension: gate|condition}, only for ladder.editable_roles
    elements: [],            // [{id, name, trl, trl_ev, mrl, mrl_ev, architecture, sourcing, oem}]
    team: [],                // [{id, name, coverage, evidence, key_person}]
    rubrics: Object.fromEntries(RUBRIC_DIMENSIONS.map((d) => [d, { level: null, evidence: "claimed" }])),
    regulatory: {},          // {standard_key: {applies, status, evidence}}
    risk_scores: {},         // {proposal key: {p, i}}
    user_risks: [],          // [{id, title, dimension, p, i, mitigation}]
    spec_category: "",       // spec library category the benchmarks come from
    specs: [],               // [{id, spec, claimed, demonstrated, evidence, bench_value, bench_source, bench_url}]
    funding: { domains: [], state: "" },  // Funding Map handoff (investor and founder lenses)
    example: "",             // id of the worked example this started from (all fictional); "" for the reader's own
    next_id: 1,
  };
}

export function stagesFor(ladder, lens) {
  return Object.keys(ladder.stages).filter((s) => ladder.stages[s].lenses.includes(lens));
}

// Unique, readable keys: blank names become "Element 2", repeats get " (2)".
export function itemKeys(items, fallback) {
  const seen = {};
  return items.map((it, i) => {
    let k = (it.name || "").trim() || `${fallback} ${i + 1}`;
    seen[k] = (seen[k] || 0) + 1;
    return seen[k] > 1 ? `${k} (${seen[k]})` : k;
  });
}

export function toDimensions(state) {
  const ek = itemKeys(state.elements, "Element");
  const tk = itemKeys(state.team, "Capability");
  const dims = {
    technology: { elements: state.elements.map((e, i) => ({ key: ek[i], level: e.trl, evidence: e.trl_ev })) },
    manufacturing: { elements: state.elements.map((e, i) => ({ key: ek[i], level: e.mrl, evidence: e.mrl_ev })) },
    team: { capabilities: state.team.map((c, i) => ({ key: tk[i], coverage: c.coverage, evidence: c.evidence, key_person: !!c.key_person })) },
    regulatory: {
      standards: Object.entries(state.regulatory).map(([key, s]) => ({
        key, applies: !!s.applies, status: s.status, evidence: s.evidence })),
    },
  };
  for (const d of RUBRIC_DIMENSIONS) dims[d] = { level: state.rubrics[d].level, evidence: state.rubrics[d].evidence };
  return dims;
}

// The ladder's roles with the reader's changes (Josh 2026-12-03: regulatory is the reader's choice).
export function rolesFor(state, ladder) {
  const out = { ...ladder.roles };
  for (const [d, r] of Object.entries(state.roles || {})) if ((ladder.editable_roles || []).includes(d)) out[d] = r;
  return out;
}

export function minimumsFor(state, ladder) {
  return stage_minimums(ladder, state.stage, state.overrides[state.stage]);
}

// Proposal ids use the item's stable id ("#3"), not its display name, so renaming an element or
// capability keeps its P and I. Rubric dimensions and standards already have fixed keys.
export function idMap(state) {
  const ek = itemKeys(state.elements, "Element"), tk = itemKeys(state.team, "Capability");
  const el = Object.fromEntries(state.elements.map((e, i) => [ek[i], `#${e.id}`]));
  return { technology: el, manufacturing: el, team: Object.fromEntries(state.team.map((c, i) => [tk[i], `#${c.id}`])) };
}

export const riskKey = (r, ids = {}) => `${r.dimension}|${ids[r.dimension]?.[r.key] ?? r.key}|${r.reason}`;

// Everything the page shows, from the state alone.
export function assess(state, data) {
  const minimums = minimumsFor(state, data.ladder);
  const dims = toDimensions(state);
  const result = verdict(dims, minimums, rolesFor(state, data.ladder));
  const t = data.risk.thresholds, ids = idMap(state);
  const proposed = propose_risks(result, dims).map((r) => {
    const id = riskKey(r, ids), s = state.risk_scores[id] || {};
    const p = s.p ?? null, i = s.i ?? null, v = rpv(p, i);
    return { ...r, id, probability: p, impact: i, rpv: v, tier: tier(v, t), source: "proposed" };
  });
  const user = state.user_risks.map((u) => {
    const v = rpv(u.p ?? null, u.i ?? null);
    return { ...u, probability: u.p ?? null, impact: u.i ?? null, rpv: v, tier: tier(v, t), source: "user" };
  });
  return { minimums, result, risks: { proposed, user } };
}

// Highest RPV first; unscored last; ties keep their order.
export function byRpv(risks) {
  return risks.map((r, n) => [r, n])
    .sort(([a, i], [b, j]) => (b.rpv ?? -1) - (a.rpv ?? -1) || i - j)
    .map(([r]) => r);
}

export { DIMENSIONS };
