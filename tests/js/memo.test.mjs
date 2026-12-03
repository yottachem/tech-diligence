// The one-page memo (lens-driven content) and the saved-file round trip (site/static/memo.js).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { emptyState, assess } from "../../site/static/model.js";
import { memo, gapItems, bySize, toSaved, fromSaved, saveName, MEMO_ITEMS, SAVE_FORMAT } from "../../site/static/memo.js";

const data = JSON.parse(readFileSync(new URL("../fixtures/site-data.json", import.meta.url)));
const sample = (over = {}) => ({ ...emptyState(data.ladder), ...structuredClone(data.sample), ...over });
const titles = (m) => m.sections.map((s) => s.title);

test("memo header, verdict word, and rows follow the lens and display order", () => {
  const m = memo(sample(), data, "2026-12-02");
  assert.equal(m.company, "Sample Instruments (fictional)");
  assert.equal(m.word, "Pass");
  assert.equal(m.status, "not_met");
  assert.deepEqual(m.rows.map((r) => r.dimension), ["technology", "manufacturing", "ip", "team", "customer", "software", "regulatory"]);
  const mfg = m.rows.find((r) => r.dimension === "manufacturing");
  assert.equal(mfg.level, "MRL 3 (Single-use cartridge)");
  assert.equal(mfg.evidence, "Claimed");
  assert.match(m.weakest, /^Team: Process and manufacturing engineering, 1 below/);
});

test("each lens gets its own memo focus", () => {
  assert.deepEqual(titles(memo(sample(), data, "d")), ["Milestones the round must buy", "Evidence to see before investing"]);
  assert.deepEqual(titles(memo(sample({ lens: "founder" }), data, "d")), ["Gaps ordered by cost and time to close"]);
  const acq = memo(sample({ lens: "acquirer", stage: "acquisition" }), data, "d");
  assert.deepEqual(titles(acq), ["Transfer and integration risks", "Deal protections tied to gates"]);
  assert.equal(acq.word, "Walk");
});

test("investor milestones target the next stage's minimums", () => {
  const m = memo(sample(), data, "d");
  const ms = m.sections[0];
  assert.match(ms.intro, /Series B/);
  const cart = ms.items.find((x) => x.what === "Manufacturing readiness: Single-use cartridge");
  assert.equal(cart.text, `MRL 3 to MRL ${data.ladder.stages.series_b.minimums.manufacturing}`);
  // regulatory is a condition, never a milestone gate
  assert.ok(ms.items.filter((x) => x.what.startsWith(data.dimensions.regulatory.name)).every((x) => x.tag === "Condition"));
});

test("investor at the last round targets its own minimums", () => {
  const m = memo(sample({ stage: "series_b" }), data, "d");
  assert.match(m.sections[0].intro, /last round/);
});

test("founder gaps: shortfalls largest first, then evidence, then unscored", () => {
  const s = sample({ lens: "founder" });
  s.rubrics.ip.level = null;
  const items = memo(s, data, "d").sections[0].items;
  // shown items keep the order gap, condition, evidence, not scored (the cap may cut the tail; bySize covers it)
  const rank = items.map((x) => ["Gap", "Condition", "Evidence", "Not scored"].indexOf(x.tag));
  assert.ok(rank.every((r, n) => r >= 0 && (n === 0 || r >= rank[n - 1])), rank.join(","));
  assert.ok(rank.includes(2));
  // the team gap (1 step of 2 on its scale) outranks the cartridge MRL gap (1 step of 9)
  assert.equal(items[0].what, "Team: Process and manufacturing engineering");
});

test("bySize is stable and keeps kinds in order", () => {
  const r = assess(sample(), data).result;
  const sorted = bySize(gapItems(r));
  const order = sorted.map((x) => x.kind);
  assert.deepEqual(order, [...order].sort((a, b) => ["shortfall", "claim_only", "unscored"].indexOf(a) - ["shortfall", "claim_only", "unscored"].indexOf(b)));
  // regulatory (a condition) never leads the shortfalls, though its 4-level scale makes its gaps large
  const short = sorted.filter((x) => x.kind === "shortfall");
  assert.ok(short.findIndex((x) => x.role === "condition") > short.findLastIndex((x) => x.role === "gate"));
});

test("acquirer transfer risks come from key-person, OEM, and sourcing tags", () => {
  const m = memo(sample({ lens: "acquirer", stage: "acquisition" }), data, "d");
  const tags = m.sections[0].items.map((x) => `${x.tag}|${x.what}`);
  assert.ok(tags.includes("Key person|Team: Firmware and embedded software"));
  assert.ok(tags.includes("Partner|Technology readiness: Single-use cartridge"));
  const prot = m.sections[1].items;
  assert.ok(prot.some((x) => x.tag === "Earn-out"));
  assert.ok(prot.filter((x) => x.what.startsWith(data.dimensions.regulatory.name)).every((x) => x.tag === "Escrow" || x.tag === "Pre-close"));
});

test("sections cap at MEMO_ITEMS and count the rest", () => {
  const s = sample({ lens: "founder" });
  for (let n = 0; n < 12; n++) s.elements.push({ id: 100 + n, name: `Extra ${n}`, trl: 1, trl_ev: "internal", mrl: 1, mrl_ev: "internal" });
  const sec = memo(s, data, "d").sections[0];
  assert.equal(sec.items.length, MEMO_ITEMS);
  assert.ok(sec.more > 0);
});

test("top risks: scored only, highest RPV first, at most five", () => {
  const m = memo(sample(), data, "d");
  assert.equal(m.risks.top[0].what, "Manufacturing readiness: Single-use cartridge");
  assert.equal(m.risks.top[0].rpv, 20);
  assert.ok(m.risks.top.length <= 5);
  assert.ok(m.risks.unscored > 0);
  assert.equal(m.risks.top.find((r) => r.what.startsWith("Sole supplier")).dimension, "Manufacturing readiness");
});

test("changed minimums are named in the notes", () => {
  const m = memo(sample({ overrides: { series_a: { technology: 3 } } }), data, "d");
  assert.match(m.notes[0], /changed Technology readiness/);
  assert.doesNotMatch(memo(sample(), data, "d").notes[0], /changed/);
});

test("empty state builds a memo without errors", () => {
  const m = memo(emptyState(data.ladder), data, "d");
  assert.equal(m.company, "Unnamed company");
  assert.equal(m.status, "incomplete");
  assert.deepEqual(m.risks.top, []);
});

// ---------------------------------------------------------------- save and load

test("save and load round-trips the full state", () => {
  const s = sample({ overrides: { series_a: { technology: 3, regulatory: null } } });
  const back = fromSaved(JSON.parse(JSON.stringify(toSaved(s, "2026-12-02T12:00:00Z"))), data);
  assert.deepEqual(back, { ...emptyState(data.ladder), ...s, rubrics: s.rubrics });
  assert.deepEqual(assess(back, data), assess(s, data));
});

test("load rejects other files and newer versions", () => {
  assert.throws(() => fromSaved({ hello: 1 }, data), /not a saved assessment/);
  assert.throws(() => fromSaved(null, data), /not a saved assessment/);
  assert.throws(() => fromSaved({ format: SAVE_FORMAT, version: 99, state: {} }, data), /newer version/);
});

test("load keeps only valid values from a damaged file", () => {
  const bad = { format: SAVE_FORMAT, version: 1, state: {
    company: 42, lens: "acquirer", stage: "seed",
    overrides: { seed: { technology: 99 }, nope: { technology: 3 }, acquisition: { ip: 2, bogus: 1 } },
    elements: [{ id: 3, name: "A", trl: 12, trl_ev: "rumor", mrl: 4, architecture: "alien", oem: "yes" }, { id: 3, name: "dup" }, "x", { name: "no id" }],
    team: [{ id: 9, coverage: "excellent", key_person: 1 }],
    rubrics: { ip: { level: 2.5 }, customer: "x" },
    regulatory: { "iec-61010-1": { applies: true, status: "certified", evidence: "field" }, "made-up": { applies: true } },
    risk_scores: { "ip|ip|claim_only": { p: 6, i: 2 }, "a:b": { p: 1, i: 1 } },
    user_risks: [{ id: 4, title: "<b>x</b>", dimension: "finance", p: 0, i: 5 }],
    next_id: 2,
  } };
  const s = fromSaved(bad, data);
  assert.equal(s.company, "");
  assert.equal(s.lens, "acquirer");
  assert.equal(s.stage, "acquisition");          // seed is not an acquirer stage
  assert.deepEqual(s.overrides, { acquisition: { ip: 2 } });
  assert.deepEqual(s.elements, [{ id: 3, name: "A", trl: null, trl_ev: "claimed", mrl: 4, mrl_ev: "claimed", architecture: "", sourcing: "", oem: false }]);
  assert.deepEqual(s.team, [{ id: 9, name: "", coverage: "", evidence: "claimed", key_person: false }]);
  assert.deepEqual(s.rubrics.ip, { level: null, evidence: "claimed" });
  assert.deepEqual(Object.keys(s.regulatory), ["iec-61010-1"]);
  assert.deepEqual(s.risk_scores, { "ip|ip|claim_only": { p: null, i: 2 } });
  assert.deepEqual(s.user_risks, [{ id: 4, title: "<b>x</b>", dimension: "", p: null, i: 5, mitigation: "" }]);
  assert.equal(s.next_id, 10);                   // above every id kept, so new items never collide
  assess(s, data);                               // and the page can score it
});

test("save file name comes from the company", () => {
  assert.equal(saveName(sample(), "2026-12-02"), "sample-instruments-fictional-diligence-2026-12-02.json");
  assert.equal(saveName(emptyState(data.ladder), "2026-12-02"), "assessment-diligence-2026-12-02.json");
});

test("the stage note appears in the memo only for its stage", () => {
  const acq = memo(sample({ lens: "acquirer", stage: "acquisition" }), data, "d");
  assert.ok(acq.notes.includes(data.ladder.stage_notes.acquisition));
  assert.ok(!memo(sample(), data, "d").notes.includes(data.ladder.stage_notes.acquisition));
});

test("a changed role is named in the memo and survives save and load", () => {
  const s = sample({ roles: { regulatory: "gate" } });
  assert.ok(memo(s, data, "d").notes.some((n) => n.includes("made Regulatory, safety and compliance a gate")));
  assert.deepEqual(fromSaved(JSON.parse(JSON.stringify(toSaved(s, "t"))), data).roles, { regulatory: "gate" });
  const bad = toSaved(sample({ roles: { regulatory: "maybe", ip: "condition" } }), "t");
  assert.deepEqual(fromSaved(bad, data).roles, {});
});
