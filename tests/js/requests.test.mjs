// Data-room request list (site/static/requests.js).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { requestList, asText, toQuery, fromQuery } from "../../site/static/requests.js";

const data = JSON.parse(readFileSync(new URL("../fixtures/site-data.json", import.meta.url)));
const R = data.requests.requests;
const base = { lens: "investor", stage: "seed", standards: [], software: true, oem: false, next: false, overrides: {} };
const asks = (l, d) => (l.groups.find((g) => g.dimension === d)?.items || []).map((x) => x.ask);

test("a request appears once the stage minimum reaches its level", () => {
  const seed = requestList(data, base), b = requestList(data, { ...base, stage: "series_b" });
  const t8 = R.technology.find((r) => r.level === 8 && !r.lenses).ask;
  const t4 = R.technology.find((r) => r.level === 4).ask;
  assert.ok(asks(seed, "technology").includes(t4));      // seed TRL minimum is 4
  assert.ok(!asks(seed, "technology").includes(t8));
  assert.ok(!asks(b, "technology").includes(t8));          // Series B TRL minimum is 7
  assert.ok(seed.count < b.count);
  assert.ok(b.count < requestList(data, { ...base, lens: "acquirer", stage: "acquisition" }).count);
});

test("lens, software, and OEM narrow the list", () => {
  const acqOnly = R.ip.find((r) => r.lenses?.includes("acquirer")).ask;
  assert.ok(!asks(requestList(data, base), "ip").includes(acqOnly));
  assert.ok(asks(requestList(data, { ...base, lens: "acquirer", stage: "acquisition" }), "ip").includes(acqOnly));
  assert.equal(asks(requestList(data, { ...base, software: false }), "software").length, 0);
  const oem = R.manufacturing.find((r) => r.when === "oem").ask;
  assert.ok(!asks(requestList(data, base), "manufacturing").includes(oem));
  assert.ok(asks(requestList(data, { ...base, oem: true }), "manufacturing").includes(oem));
});

test("regulatory requests are built per applicable standard up to the stage minimum", () => {
  const name = data.dimensions.regulatory.standards.find((s) => s.key === "iec-61010-1").name;
  const forStd = (l) => asks(l, "regulatory").filter((a) => a.startsWith(name));
  assert.equal(forStd(requestList(data, base)).length, 0);                                   // not ticked
  assert.equal(forStd(requestList(data, { ...base, standards: ["iec-61010-1"] })).length, 1); // seed: identified
  assert.equal(forStd(requestList(data, { ...base, standards: ["iec-61010-1"], lens: "acquirer", stage: "acquisition" })).length, 3);
});

test("changed minimums change the list; next-stage items are flagged and come last", () => {
  const raised = requestList(data, { ...base, overrides: { technology: 8 } });
  assert.ok(asks(raised, "technology").includes(R.technology.find((r) => r.level === 8 && !r.lenses).ask));
  const nx = requestList(data, { ...base, next: true });
  assert.equal(nx.nextStage, "series_a");
  const tech = nx.groups.find((g) => g.dimension === "technology").items;
  assert.ok(tech.some((x) => x.next));
  assert.ok(tech.findIndex((x) => x.next) > tech.findLastIndex((x) => !x.next));
  assert.equal(requestList(data, { ...base, stage: "series_b", next: true }).nextStage, null); // last investor stage
});

test("plain text numbers every request and names the stage", () => {
  const l = requestList(data, base);
  const text = asText(l, data, "Acme");
  assert.match(text, /^Data-room request list: Acme \(Seed, investor view\)/);
  assert.equal(text.split("\n").filter((s) => /^ {3}\d+\.\d+ /.test(s)).length, l.count);
});

test("the query carries setup only and survives a round trip", () => {
  const o = { lens: "founder", stage: "series_a", standards: ["rohs", "fcc-part-15"], software: false, oem: true, next: true, overrides: { ip: 4, regulatory: null } };
  const q = toQuery(o);
  assert.deepEqual(fromQuery(q, data), o);
  assert.doesNotMatch(q, /company|score/);
  const bad = fromQuery("lens=hacker&stage=acquisition&std=rohs,made-up&min=ip.9,team.2,bogus.1,customer.", data);
  assert.equal(bad.lens, "investor");
  assert.equal(bad.stage, "seed");                       // acquisition is not an investor stage
  assert.deepEqual(bad.standards, ["rohs"]);
  assert.deepEqual(bad.overrides, { team: 2 });          // ip 9 is off its 1-5 scale
});
