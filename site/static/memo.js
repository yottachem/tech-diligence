// The one-page memo and the saved-file format. No DOM here, so node tests can run it (tests/js/memo.test.mjs).
// The lens decides what the memo focuses on (stage-ladder.yaml memo_focus); it never changes a score.
import { SCALES, EVIDENCE, TEAM_LEVELS, COMPLIANCE_LEVELS, verdict, stage_minimums, dimension_scores } from "./rules.js";
import { DISPLAY_ORDER, RUBRIC_DIMENSIONS, emptyState, stagesFor, assess, byRpv, toDimensions, rolesFor } from "./model.js";
import { specRows } from "./specs.js";

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const ITEMIZED = ["technology", "manufacturing", "team", "regulatory"];
export const MEMO_ITEMS = 6;  // per section, so the memo stays on one page
export const MEMO_RISKS = 5;

// ---------------------------------------------------------------- labels (shared with scorer.js)

export function labels(data) {
  const FW = data.dimensions;
  const team = { 1: "Gap", 2: "Thin", 3: "Covered" };
  const reg = Object.fromEntries(FW.regulatory.statuses.map((s) => [s.level, cap(s.key.replaceAll("_", " "))]));
  const std = Object.fromEntries(FW.regulatory.standards.map((s) => [s.key, s.name]));
  const levelText = (d, level) => {
    if (level == null) return "not scored";
    if (d === "technology") return `TRL ${level}`;
    if (d === "manufacturing") return `MRL ${level}`;
    if (d === "team") return team[level];
    if (d === "regulatory") return reg[level];
    return `${level} of 5`;
  };
  const name = (d) => FW[d].name;
  const itemName = (d, key) => (d === "regulatory" ? std[key] ?? key : key);
  // "Manufacturing readiness: Single-use cartridge", or just "IP position" for one-score dimensions
  const what = (d, key) => (key === d ? name(d) : `${name(d)}: ${itemName(d, key)}`);
  return { levelText, name, itemName, what };
}

// ---------------------------------------------------------------- gap items

const share = (d, g) => g / (SCALES[d][1] - SCALES[d][0]);

// Everything left to close against one set of minimums, in display order.
export function gapItems(result) {
  const out = [];
  const by = Object.fromEntries(result.dimensions.map((c) => [c.dimension, c]));
  for (const d of DISPLAY_ORDER) {
    const c = by[d];
    for (const b of c.below)
      out.push({ kind: "shortfall", dimension: d, key: b.key, level: b.level, target: c.minimum, gap: b.gap, role: c.role, share: share(d, b.gap) });
    for (const k of c.claim_only) out.push({ kind: "claim_only", dimension: d, key: k, target: c.minimum, role: c.role });
    if (c.status === "incomplete") for (const k of c.unscored) out.push({ kind: "unscored", dimension: d, key: k, role: c.role });
  }
  return out;
}

const KIND_ORDER = { shortfall: 0, claim_only: 1, unscored: 2 };
// Shortfalls, then claims, then unscored; within each, gates before conditions (regulatory never leads), then the
// largest gap first (share of each scale, the same measure as the weakest link).
const ROLE_ORDER = { gate: 0, condition: 1 };
export const bySize = (items) => items.map((x, n) => [x, n])
  .sort(([a, i], [b, j]) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || ROLE_ORDER[a.role] - ROLE_ORDER[b.role]
    || (b.share ?? 0) - (a.share ?? 0) || i - j)
  .map(([x]) => x);

function itemText(L, x) {
  if (x.kind === "shortfall") return `${L.levelText(x.dimension, x.level)} to ${L.levelText(x.dimension, x.target)}`;
  if (x.kind === "claim_only") return `meets ${L.levelText(x.dimension, x.target)} on claimed evidence only; needs internal, independent, or field data`;
  return x.key === x.dimension ? "nothing entered yet" : "not scored yet";
}

// ---------------------------------------------------------------- lens focus

function nextStage(state, ladder) {
  const s = stagesFor(ladder, state.lens), i = s.indexOf(state.stage);
  return i >= 0 && i < s.length - 1 ? s[i + 1] : null;
}

function capped(items) {
  return { items: items.slice(0, MEMO_ITEMS), more: Math.max(0, items.length - MEMO_ITEMS) };
}

function investorFocus(state, data, a, L) {
  const ladder = data.ladder, next = nextStage(state, ladder);
  const target = next ?? state.stage, tname = ladder.stages[target].name;
  const mins = stage_minimums(ladder, target, state.overrides[target]);
  const r = next ? verdict(toDimensions(state), mins, rolesFor(state, ladder)) : a.result;
  const milestones = bySize(gapItems(r).filter((x) => x.kind === "shortfall")).map((x) => ({
    tag: x.role === "gate" ? "Milestone" : "Condition", what: L.what(x.dimension, x.key), text: itemText(L, x) }));
  const evidence = gapItems(a.result).filter((x) => x.kind !== "shortfall").map((x) => ({
    tag: x.kind === "claim_only" ? "Evidence" : "Not scored", what: L.what(x.dimension, x.key), text: itemText(L, x) }));
  return [
    { title: "Milestones the round must buy",
      intro: next ? `What the company must reach with this money to meet the ${tname} minimums at its next raise.`
        : `${tname} is the last round on the ladder; these close the gaps at ${tname}.`,
      empty: `Already meets the ${tname} minimums on the scores entered.`, ...capped(milestones) },
    { title: "Evidence to see before investing",
      intro: "Scores the verdict depends on that rest on claims alone, or are not scored yet.",
      empty: "Every score the verdict depends on has data behind it.", ...capped(evidence) },
  ];
}

function founderFocus(state, data, a, L) {
  const sname = data.ladder.stages[state.stage].name;
  const items = bySize(gapItems(a.result)).map((x) => ({
    tag: { shortfall: x.role === "gate" ? "Gap" : "Condition", claim_only: "Evidence", unscored: "Not scored" }[x.kind],
    what: L.what(x.dimension, x.key), text: itemText(L, x) }));
  return [{ title: "Gaps ordered by cost and time to close",
    intro: `What stands between the company and the ${sname} minimums. Largest gaps first, since they take longest; evidence gaps after, since data that already exists is usually the quickest to close. Order is by gap size, a proxy: re-sort with your own estimates.`,
    empty: `Meets the ${sname} minimums on the scores entered, with data behind each.`, ...capped(items) }];
}

function acquirerFocus(state, data, a, L) {
  const transfer = [];
  const tk = toDimensions(state).team.capabilities;
  for (const c of tk) if (c.key_person) transfer.push({ tag: "Key person", what: L.what("team", c.key),
    text: "one person holds critical, undocumented knowledge; retention terms and a documented handover" });
  const ek = toDimensions(state).technology.elements.map((e) => e.key);
  state.elements.forEach((e, i) => {
    if (e.oem) transfer.push({ tag: "OEM module", what: L.what("technology", ek[i]),
      text: "depends on a third-party module; confirm the supply agreement survives a change of control" });
    if (e.sourcing === "partner" || e.sourcing === "buy") transfer.push({ tag: e.sourcing === "partner" ? "Partner" : "Bought in",
      what: L.what("technology", ek[i]), text: `${e.sourcing === "partner" ? "made with a partner" : "bought in"}; confirm the agreement assigns to the acquirer` });
  });
  const protections = bySize(gapItems(a.result)).map((x) => {
    const tag = x.kind === "unscored" ? "Score first" : x.kind === "claim_only" ? "Pre-close"
      : x.role === "gate" ? "Earn-out" : "Escrow";
    const text = x.kind === "shortfall" ? `reaches ${L.levelText(x.dimension, x.target)} (now ${L.levelText(x.dimension, x.level)})`
      : x.kind === "claim_only" ? `data confirms ${L.levelText(x.dimension, x.target)} before signing` : itemText(L, x);
    return { tag, what: L.what(x.dimension, x.key), text };
  });
  return [
    { title: "Transfer and integration risks", intro: "Dependencies that may not move with the company.",
      empty: "No key-person, OEM-module, partner, or bought-in dependencies entered.", ...capped(transfer) },
    { title: "Deal protections tied to gates", intro: "Each open gap as a term the deal could carry: an earn-out milestone, an escrow release trigger, or a condition to verify before close. Starting points for counsel, not terms.",
      empty: "No open gaps at this stage on the scores entered.", ...capped(protections) },
  ];
}

const FOCUS = { investor: investorFocus, founder: founderFocus, acquirer: acquirerFocus };

// ---------------------------------------------------------------- the memo

function lowestEvidence(d, dims) {
  const grades = dimension_scores(d, dims[d]).filter((s) => s.level != null).map((s) => EVIDENCE.indexOf(s.evidence ?? "claimed"));
  return grades.length ? EVIDENCE[Math.min(...grades.map((g) => (g < 0 ? 0 : g)))] : null;
}

export function memo(state, data, today) {
  const L = labels(data), ladder = data.ladder, lens = ladder.lenses[state.lens];
  const a = assess(state, data), dims = toDimensions(state);
  const grade = Object.fromEntries(data.evidence.grades.map((g) => [g.key, g.name]));
  const by = Object.fromEntries(a.result.dimensions.map((c) => [c.dimension, c]));
  const w = a.result.weakest;
  const rows = DISPLAY_ORDER.map((d) => {
    const c = by[d], na = c.status === "not_applicable";
    return { dimension: d, name: L.name(d), status: c.status,
      level: na ? "No standard applies" : L.levelText(d, c.level) + (c.weakest && c.weakest !== d ? ` (${L.itemName(d, c.weakest)})` : ""),
      minimum: c.minimum == null ? "Not checked" : L.levelText(d, c.minimum),
      evidence: na ? "" : grade[lowestEvidence(d, dims)] ?? "" };
  });
  const scored = byRpv([...a.risks.proposed, ...a.risks.user]).filter((r) => r.rpv != null);
  const risks = scored.slice(0, MEMO_RISKS).map((r) => ({
    tier: r.tier, rpv: r.rpv, p: r.probability, i: r.impact,
    what: r.source === "user" ? (r.title || "Untitled risk") : L.what(r.dimension, r.key),
    dimension: r.dimension ? L.name(r.dimension) : "General",
    why: r.source === "user" ? r.mitigation || "" :
      { shortfall: "Below the stage minimum", claim_only: "Claimed evidence only", key_person: "Key-person dependence" }[r.reason] }));
  const total = a.risks.proposed.length + a.risks.user.length;
  const changed = Object.keys(state.overrides[state.stage] || {});
  const notes = [
    `Stage minimums are the author's judgment, not a standard${changed.length ? `; the assessor changed ${changed.map(L.name).join(", ")}` : ""}.`,
    ...(ladder.stage_notes?.[state.stage] ? [ladder.stage_notes[state.stage]] : []),
    ...Object.entries(state.roles || {}).filter(([d, r]) => r !== ladder.roles[d]).map(([d, r]) =>
      `The assessor made ${L.name(d)} ${r === "gate" ? "a gate: a shortfall reads \"does not meet\"" : "a condition: a shortfall reads \"with conditions\""}.`),
    "Each dimension's level is its weakest item; there is no composite score. Evidence shows the lowest grade behind each dimension.",
    "Technical diligence only: market size, financials, and valuation are out of scope. A planning aid, not legal, investment, or regulatory advice.",
  ];
  return {
    fictional: (data.examples || []).some((e) => e.id === state.example),
    company: state.company.trim() || "Unnamed company", lens: lens.name, stage: ladder.stages[state.stage].name, date: today,
    word: lens.verdicts[a.result.verdict], status: a.result.verdict, focus: lens.memo_focus,
    weakest: w ? `${L.what(w.dimension, w.key ?? w.dimension)}, ${w.shortfall} below the minimum` : null,
    rows, sections: FOCUS[state.lens](state, data, a, L),
    risks: { top: risks, more: Math.max(0, scored.length - risks.length), unscored: total - scored.length },
    specs: specRows(state, data.evidence.grades),
    notes,
  };
}

// ---------------------------------------------------------------- save and load

export const SAVE_FORMAT = "tech-diligence-assessment";
export const SAVE_VERSION = 1;

export function toSaved(state, savedAt) {
  return { format: SAVE_FORMAT, version: SAVE_VERSION, saved: savedAt, state: structuredClone(state) };
}

export function saveName(state, date) {
  const slug = state.company.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
  return `${slug || "assessment"}-diligence-${date}.json`;
}

const isObj = (v) => v != null && typeof v === "object" && !Array.isArray(v);
const str = (v) => (typeof v === "string" ? v : "");
const int = (v, lo, hi) => (Number.isInteger(v) && v >= lo && v <= hi ? v : null);
const grade = (v) => (EVIDENCE.includes(v) ? v : "claimed");
const pick = (v, allowed) => (allowed.includes(v) ? v : "");
const arr = (v) => (Array.isArray(v) ? v.filter(isObj) : []);

// A saved file is the reader's own, but it is still input: keep only known fields with valid values,
// so a hand-edited or damaged file can never break the page. Throws an Error with a readable message.
export function fromSaved(obj, data) {
  if (!isObj(obj) || obj.format !== SAVE_FORMAT) throw new Error("This file is not a saved assessment from this scorecard.");
  if (!(obj.version <= SAVE_VERSION)) throw new Error("This file was saved by a newer version of the scorecard. Reload the page and try again.");
  const s = isObj(obj.state) ? obj.state : {}, ladder = data.ladder, FW = data.dimensions;
  const out = emptyState(ladder);
  out.company = str(s.company);
  if (s.lens in ladder.lenses) out.lens = s.lens;
  const stages = stagesFor(ladder, out.lens);
  out.stage = stages.includes(s.stage) ? s.stage : stages.includes(out.stage) ? out.stage : stages[0];
  for (const [st, ov] of Object.entries(isObj(s.overrides) ? s.overrides : {})) {
    if (!(st in ladder.stages) || !isObj(ov)) continue;
    const keep = {};
    for (const [d, v] of Object.entries(ov)) if (d in SCALES && (v === null || int(v, ...SCALES[d]) !== null)) keep[d] = v;
    if (Object.keys(keep).length) out.overrides[st] = keep;
  }
  const ids = new Set();
  const id = (v) => (Number.isInteger(v) && v > 0 && !ids.has(v) ? (ids.add(v), v) : null);
  const tags = FW.technology.element_tags;
  for (const e of arr(s.elements)) {
    const i = id(e.id);
    if (i == null) continue;
    out.elements.push({ id: i, name: str(e.name), trl: int(e.trl, ...SCALES.technology), trl_ev: grade(e.trl_ev),
      mrl: int(e.mrl, ...SCALES.manufacturing), mrl_ev: grade(e.mrl_ev),
      architecture: pick(e.architecture, tags.architecture), sourcing: pick(e.sourcing, tags.sourcing), oem: e.oem === true });
  }
  for (const c of arr(s.team)) {
    const i = id(c.id);
    if (i == null) continue;
    out.team.push({ id: i, name: str(c.name), coverage: pick(c.coverage, Object.keys(TEAM_LEVELS)), evidence: grade(c.evidence), key_person: c.key_person === true });
  }
  for (const d of RUBRIC_DIMENSIONS) {
    const r = isObj(s.rubrics) && isObj(s.rubrics[d]) ? s.rubrics[d] : {};
    out.rubrics[d] = { level: int(r.level, ...SCALES[d]), evidence: grade(r.evidence) };
  }
  const known = new Set(FW.regulatory.standards.map((x) => x.key));
  for (const [k, v] of Object.entries(isObj(s.regulatory) ? s.regulatory : {})) {
    if (!known.has(k) || !isObj(v)) continue;
    out.regulatory[k] = { applies: v.applies === true, status: v.status in COMPLIANCE_LEVELS ? v.status : null, evidence: grade(v.evidence) };
  }
  for (const [k, v] of Object.entries(isObj(s.risk_scores) ? s.risk_scores : {})) {
    if (!isObj(v) || k.includes(":")) continue;
    const p = int(v.p, 1, 5), i = int(v.i, 1, 5);
    if (p != null || i != null) out.risk_scores[k] = { p, i };
  }
  for (const u of arr(s.user_risks)) {
    const i = id(u.id);
    if (i == null) continue;
    out.user_risks.push({ id: i, title: str(u.title), dimension: pick(u.dimension, DISPLAY_ORDER), p: int(u.p, 1, 5), i: int(u.i, 1, 5), mitigation: str(u.mitigation) });
  }
  if ((data.specs?.categories || []).some((c) => c.key === s.spec_category)) out.spec_category = s.spec_category;
  for (const r of arr(s.specs)) {
    const i = id(r.id);
    if (i == null) continue;
    out.specs.push({ id: i, spec: str(r.spec), claimed: str(r.claimed), demonstrated: str(r.demonstrated), evidence: grade(r.evidence),
      bench_value: str(r.bench_value), bench_source: str(r.bench_source), bench_url: /^https:\/\/\S+$/.test(str(r.bench_url)) ? r.bench_url : "" });
  }
  if ((data.examples || []).some((e) => e.id === s.example)) out.example = s.example;
  const fd = isObj(s.funding) ? s.funding : {}, F = data.funding || { domains: {}, states: {} };
  out.funding = { domains: [...new Set(Array.isArray(fd.domains) ? fd.domains : [])].filter((d) => d in F.domains),
    state: fd.state in F.states ? fd.state : "" };
  for (const [d, r] of Object.entries(isObj(s.roles) ? s.roles : {}))
    if ((ladder.editable_roles || []).includes(d) && (r === "gate" || r === "condition") && r !== ladder.roles[d]) out.roles[d] = r;
  out.next_id = Math.max(Number.isInteger(s.next_id) ? s.next_id : 1, ...[...ids].map((n) => n + 1), 1);
  return out;
}
