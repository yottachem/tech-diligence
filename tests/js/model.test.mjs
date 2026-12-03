// The scorer's state model (site/static/model.js) maps page state onto rules.js inputs.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { assess, byRpv, emptyState, itemKeys, riskKey, stagesFor, toDimensions } from "../../site/static/model.js";

const data = JSON.parse(readFileSync(new URL("../fixtures/site-data.json", import.meta.url)));

test("item keys are unique and readable", () => {
  assert.deepEqual(itemKeys([{ name: "Optics" }, { name: "" }, { name: " Optics " }], "Element"),
    ["Optics", "Element 2", "Optics (2)"]);
});

test("stages follow the lens", () => {
  assert.deepEqual(stagesFor(data.ladder, "acquirer"), ["acquisition"]);
  assert.ok(stagesFor(data.ladder, "investor").includes("series_a"));
  assert.equal(emptyState(data.ladder).stage, "series_a");
});

test("empty state is incomplete with no risks", () => {
  const a = assess(emptyState(data.ladder), data);
  assert.equal(a.result.verdict, "incomplete");
  assert.deepEqual(a.risks.proposed, []);
});

test("elements feed technology and manufacturing; unticked standards are ignored", () => {
  const s = emptyState(data.ladder);
  s.elements = [{ id: 1, name: "Optics", trl: 6, trl_ev: "internal", mrl: 3, mrl_ev: "claimed" }];
  s.regulatory = { rohs: { applies: false, status: "certified" }, weee: { applies: true, status: "identified", evidence: "internal" } };
  const d = toDimensions(s);
  assert.deepEqual(d.technology.elements, [{ key: "Optics", level: 6, evidence: "internal" }]);
  assert.deepEqual(d.manufacturing.elements, [{ key: "Optics", level: 3, evidence: "claimed" }]);
  const a = assess(s, data);
  const reg = a.result.dimensions.find((c) => c.dimension === "regulatory");
  assert.equal(reg.level, 1);
});

// Weakest link compares shortfall as a share of each scale: one step on the 3-level team scale
// outweighs one step of TRL or MRL.
test("the preview sample does not meet Series A; the team gap is the weakest link", () => {
  const s = { ...emptyState(data.ladder), ...structuredClone(data.sample) };
  const a = assess(s, data);
  assert.equal(a.result.verdict, "not_met");
  assert.deepEqual(a.result.weakest, { dimension: "team", key: "Process and manufacturing engineering", shortfall: 1 });
  const top = byRpv([...a.risks.proposed, ...a.risks.user])[0];
  assert.equal(top.id, "manufacturing|#2|shortfall");
  assert.equal(top.rpv, 20);
  assert.equal(top.tier, "critical");
});

test("overrides change the minimum only for that stage", () => {
  const s = emptyState(data.ladder);
  s.overrides = { series_a: { technology: 3 } };
  assert.equal(assess(s, data).minimums.technology, 3);
  s.stage = "seed";
  assert.equal(assess(s, data).minimums.technology, data.ladder.stages.seed.minimums.technology);
});

test("risk keys are stable", () => {
  assert.equal(riskKey({ dimension: "ip", key: "ip", reason: "claim_only" }), "ip|ip|claim_only");
});

test("renaming an element keeps its risk scores", () => {
  const s = { ...emptyState(data.ladder), ...structuredClone(data.sample) };
  const scored = (st) => assess(st, data).risks.proposed.find((r) => r.id === "manufacturing|#2|shortfall");
  assert.equal(scored(s).rpv, 20);
  s.elements.find((e) => e.id === 2).name = "Cartridge v2";
  assert.equal(scored(s).key, "Cartridge v2");
  assert.equal(scored(s).rpv, 20);
});

test("key-person flags propose a team risk, scored by capability id", () => {
  const s = { ...emptyState(data.ladder), ...structuredClone(data.sample) };
  const kp = assess(s, data).risks.proposed.filter((r) => r.reason === "key_person");
  assert.deepEqual(kp.map((r) => [r.id, r.key, r.rpv]), [["team|#6|key_person", "Firmware and embedded software", 9]]);
  s.team.find((c) => c.id === 6).key_person = false;
  assert.equal(assess(s, data).risks.proposed.filter((r) => r.reason === "key_person").length, 0);
});

test("the reader can make regulatory a gate; other roles stay fixed", () => {
  const s = { ...emptyState(data.ladder), ...structuredClone(data.sample), stage: "seed" };
  s.team.forEach((c) => { c.coverage = "covered"; c.key_person = false; });
  const reg = (st) => assess(st, data).result.dimensions.find((c) => c.dimension === "regulatory");
  assert.equal(reg(s).role, "condition");
  assert.equal(reg(s).status, "conditions");          // IEC 61326-1 not identified, below Identified
  s.roles = { regulatory: "gate" };
  assert.equal(reg(s).status, "not_met");
  assert.equal(assess(s, data).result.verdict, "not_met");
  s.roles = { ip: "condition" };                       // not editable: ignored
  assert.equal(assess(s, data).result.dimensions.find((c) => c.dimension === "ip").role, "gate");
});
