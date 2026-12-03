// Worked examples (src/diligence/examples/, fictional) and the Funding Map handoff (site/static/examples.js).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { exampleOf, exampleState, fundingUrl } from "../../site/static/examples.js";
import { emptyState, assess } from "../../site/static/model.js";
import { memo, toSaved, fromSaved } from "../../site/static/memo.js";

const data = JSON.parse(readFileSync(new URL("../fixtures/site-data.json", import.meta.url)));
const EX = data.examples;

test("three examples, one per lens", () => {
  assert.deepEqual(EX.map((e) => e.id), ["quillfield", "fennwick", "veridane"]);
  assert.deepEqual(new Set(EX.map((e) => e.lens)), new Set(["investor", "founder", "acquirer"]));
});

test("each example reads the verdict it was written to show", () => {
  for (const ex of EX) {
    const s = exampleState(ex, data);
    assert.equal(s.lens, ex.lens);
    assert.equal(s.stage, ex.stage);
    assert.equal(assess(s, data).result.verdict, ex.verdict, ex.id);
  }
});

test("every risk score belongs to a proposed risk, and every proposed risk is scored", () => {
  for (const ex of EX) {
    const s = exampleState(ex, data), ids = assess(s, data).risks.proposed.map((r) => r.id);
    assert.deepEqual(Object.keys(s.risk_scores).sort(), [...ids].sort(), ex.id);
  }
});

test("named benchmarks resolve to the library's value and link", () => {
  for (const ex of EX) {
    const s = exampleState(ex, data);
    ex.state.specs.forEach((row, i) => {
      const got = s.specs[i];
      assert.equal(got.spec, row.spec);
      assert.ok(!("bench" in got));
      if (row.bench) {
        assert.match(got.bench_url, /^https:\/\//, `${ex.id}: ${row.bench}`);
        assert.ok(got.bench_value.startsWith(row.bench.split("|")[1]), `${ex.id}: ${row.bench}`);
      } else assert.equal(got.bench_url, "");
    });
  }
});

test("an example survives save and load unchanged, and stays labeled fictional", () => {
  for (const ex of EX) {
    const s = exampleState(ex, data);
    const back = fromSaved(JSON.parse(JSON.stringify(toSaved(s, "t"))), data);
    assert.deepEqual(back, s, ex.id);
    assert.equal(exampleOf(back, data).id, ex.id);
    assert.equal(memo(back, data, "d").fictional, true);
    assert.match(back.company, /\(fictional\)$/);
  }
  assert.equal(memo(emptyState(data.ladder), data, "d").fictional, false);
});

test("unknown example ids and funding values are dropped on load", () => {
  const s = { ...emptyState(data.ladder), example: "made-up", funding: { domains: ["diagnostics", "nope", "diagnostics"], state: "ZZ" } };
  const back = fromSaved(toSaved(s, "t"), data);
  assert.equal(back.example, "");
  assert.deepEqual(back.funding, { domains: ["diagnostics"], state: "" });
});

test("the Funding Map link carries only TRL, domains, and state, for investor and founder lenses", () => {
  const s = { ...emptyState(data.ladder), company: "Secret Co", funding: { domains: ["materials", "bogus"], state: "OH" } };
  const url = new URL(fundingUrl(s, data, 4));
  assert.equal(`${url.origin}${url.pathname}`, data.funding.url);
  assert.deepEqual([...url.searchParams.keys()].sort(), ["d", "e", "s", "t"]);
  assert.deepEqual(url.searchParams.getAll("d"), ["materials"]);
  assert.equal(url.searchParams.get("t"), "4");
  assert.doesNotMatch(url.href, /Secret/);
  assert.equal(new URL(fundingUrl(s, data, null)).searchParams.has("t"), false);
  assert.equal(fundingUrl({ ...s, lens: "founder" }, data, 4) !== null, true);
  assert.equal(fundingUrl({ ...s, lens: "acquirer", stage: "acquisition" }, data, 4), null);
});
