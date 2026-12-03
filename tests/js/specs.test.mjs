// Spec audit benchmarks from the spec library (site/static/specs.js), and the audit in the memo and saved file.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { benchOptions, benchFor, pickBench, newSpec, specRows } from "../../site/static/specs.js";
import { emptyState } from "../../site/static/model.js";
import { memo, toSaved, fromSaved } from "../../site/static/memo.js";

const data = JSON.parse(readFileSync(new URL("../fixtures/site-data.json", import.meta.url)));
const LIB = data.specs;

test("options list only stated values, grouped by field", () => {
  for (const c of LIB.categories) {
    for (const g of benchOptions(LIB, c.key)) {
      assert.ok(g.items.length > 0);
      for (const x of g.items) {
        const [, pi, fk] = x.ref.split("|");
        assert.equal(fk, g.field);
        assert.ok(c.platforms[Number(pi)].values[fk].value != null);
      }
    }
  }
  assert.deepEqual(benchOptions(LIB, "nope"), []);
  assert.deepEqual(benchOptions(LIB, ""), []);
});

test("a pick copies value, source, and link, and keeps a typed spec name", () => {
  const c = LIB.categories.find((x) => benchOptions(LIB, x.key).length);
  const ref = benchOptions(LIB, c.key)[0].items[0].ref;
  const b = benchFor(LIB, ref);
  assert.match(b.bench_url, /^https:\/\//);
  assert.ok(b.bench_value.length && b.bench_source.length);
  const blank = pickBench(newSpec(1), LIB, ref);
  assert.equal(blank.spec, b.label);
  assert.equal(blank.bench_value, b.bench_value);
  const named = pickBench({ ...newSpec(2), spec: "LoD in plasma" }, LIB, ref);
  assert.equal(named.spec, "LoD in plasma");
  // a ref that no longer resolves leaves the row as it was
  const row = { ...newSpec(3), bench_value: "kept" };
  assert.equal(pickBench(row, LIB, "spatial|999|multiplex"), row);
  assert.equal(benchFor(LIB, "garbage"), null);
});

test("memo lists entered specs with evidence names", () => {
  const s = { ...emptyState(data.ladder), specs: [
    { ...newSpec(1), spec: "Limit of detection", claimed: "0.1 pg/mL", demonstrated: "1 pg/mL", evidence: "internal", bench_value: "X: 0.06 pg/mL", bench_source: "Vendor page: Y", bench_url: "https://example.com/y" },
    newSpec(2),
  ], next_id: 3 };
  const rows = memo(s, data, "d").specs;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].evidence, data.evidence.grades.find((g) => g.key === "internal").name);
  assert.deepEqual(specRows(emptyState(data.ladder), data.evidence.grades), []);
});

test("specs survive save and load; bad values are dropped", () => {
  const s = { ...emptyState(data.ladder), spec_category: LIB.categories[0].key,
    specs: [{ ...newSpec(4), spec: "Plex", claimed: "1,000", bench_url: "https://example.com/a" }], next_id: 5 };
  assert.deepEqual(fromSaved(JSON.parse(JSON.stringify(toSaved(s, "t"))), data), s);
  const bad = toSaved({ ...s, spec_category: "made-up", specs: [{ id: 6, spec: 7, evidence: "rumor", bench_url: "javascript:alert(1)" }, { id: 6 }] }, "t");
  const back = fromSaved(bad, data);
  assert.equal(back.spec_category, "");
  assert.deepEqual(back.specs, [{ ...newSpec(6) }]);
});
