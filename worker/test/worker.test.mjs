// Worker: trim() on a synthetic ODP record, and handle() with fake fetch, cache, and rate limiter.
// Real records for Josh's patents (test/fixtures/raw/, recorded by tools/record-fixtures.sh) are checked when present.
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { test } from "node:test";
import { trim } from "../src/trim.js";
import { handle } from "../src/index.js";
import { parsePatentNumber } from "../src/number.js";

const sample = JSON.parse(readFileSync(new URL("./sample-odp.json", import.meta.url)));
const rec = sample.patentFileWrapperDataBag[0];
const env = { ALLOWED_ORIGINS: "http://localhost:8790, https://example.org", USPTO_ODP_API_KEY: "test-key" };
const req = (path, origin = "http://localhost:8790", method = "GET") => new Request(`https://w.example${path}`, { method, headers: origin ? { Origin: origin } : {} });

test("patent numbers as people type them", () => {
  assert.equal(parsePatentNumber("US 12,140,520 B2"), "12140520");
  assert.equal(parsePatentNumber("us9953588b1"), "9953588");
  assert.equal(parsePatentNumber("RE49,123"), "RE49123");
  assert.equal(parsePatentNumber("D912,345 S"), "D912345");
  assert.equal(parsePatentNumber("EP3562893B1"), null);
  assert.equal(parsePatentNumber("12/345,678"), null);
  assert.equal(parsePatentNumber(""), null);
});

test("trim keeps what the page needs and drops the rest", () => {
  const t = trim(rec);
  assert.equal(t.patent, "11111111");
  assert.equal(t.type, "Utility");
  assert.equal(t.pta_days, 120);
  assert.deepEqual(t.term_start, { date: "2017-12-01", application: "15700001", relation: "CON", cip: false }); // provisional skipped
  assert.deepEqual(t.assignments.map((a) => a.recorded), ["2018-10-01", "2022-05-01"]);
  assert.deepEqual(t.assignments[0].assignees, ["ACME SENSORS, INC."]);
  assert.equal(t.assignments[0].reel_frame, "47000/5");
  assert.equal(t.family.parents.length, 2);
  assert.equal(t.family.children[0].application, "17222222");
  assert.deepEqual(t.maintenance, [{ date: "2024-07-01", code: "M1551" }]);
  assert.deepEqual(t.terminal_disclaimer, { date: "2020-06-01" });
  assert.equal(t.expired_nonpayment, null);
  const s = JSON.stringify(t);
  for (const gone of ["inventorBag", "Somewhere", "recordAttorney", "assigneeAddress", "Jane Doe"]) assert.ok(!s.includes(gone), gone);
});

test("trim survives missing sections and reads expiry from status", () => {
  const t = trim({ applicationNumberText: "1", applicationMetaData: { applicationStatusDescriptionText: "Patent Expired Due to NonPayment of Maintenance Fees Under 37 CFR 1.362", applicationStatusDate: "2018-04-30" } });
  assert.deepEqual(t.expired_nonpayment, { date: "2018-04-30" });
  assert.deepEqual(t.assignments, []);
  assert.equal(t.pta_days, null);
  assert.equal(trim(undefined).patent, "");
});

const fakes = (status = 200, body = sample) => {
  const calls = [], store = new Map();
  return {
    calls,
    deps: {
      fetch: async (url, init) => { calls.push({ url, init }); return new Response(JSON.stringify(body), { status }); },
      cache: { match: async (k) => store.get(k.url)?.clone(), put: async (k, r) => { store.set(k.url, r); } },
    },
  };
};

test("CORS: only listed origins; preflight answered", async () => {
  const f = fakes();
  assert.equal((await handle(req("/patent/11111111", "https://evil.example"), env, f.deps)).status, 403);
  assert.equal((await handle(req("/patent/11111111", ""), env, f.deps)).status, 403);
  const pre = await handle(req("/patent/11111111", "https://example.org", "OPTIONS"), env, f.deps);
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get("Access-Control-Allow-Origin"), "https://example.org");
  assert.equal(f.calls.length, 0);
});

test("lookup: key in header, number in query, trimmed body, cached for a day", async () => {
  const f = fakes();
  const r = await handle(req("/patent/US%2011%2C111%2C111%20B2"), env, f.deps);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("Access-Control-Allow-Origin"), "http://localhost:8790");
  const body = await r.json();
  assert.equal(body.patent, "11111111");
  assert.match(body.retrieved, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(f.calls[0].init.headers["X-API-KEY"], "test-key");
  assert.match(f.calls[0].url, /q=applicationMetaData.patentNumber%3A11111111/);
  await handle(req("/patent/11111111"), env, f.deps);
  assert.equal(f.calls.length, 1, "second lookup served from cache");
});

test("errors: bad number, unknown path, no match, USPTO busy, rate limit", async () => {
  assert.equal((await handle(req("/patent/EP123"), env, fakes().deps)).status, 400);
  assert.equal((await handle(req("/other"), env, fakes().deps)).status, 404);
  assert.equal((await handle(req("/patent/11111111"), env, fakes(404, {}).deps)).status, 404);
  assert.equal((await handle(req("/patent/11111111"), env, fakes(200, { count: 0, patentFileWrapperDataBag: [] }).deps)).status, 404);
  assert.equal((await handle(req("/patent/11111111"), env, fakes(429, {}).deps)).status, 503);
  assert.equal((await handle(req("/patent/11111111"), env, fakes(500, {}).deps)).status, 502);
  const limited = { ...env, LIMITER: { limit: async () => ({ success: false }) } };
  assert.equal((await handle(req("/patent/11111111"), limited, fakes().deps)).status, 429);
  assert.equal((await handle(req("/patent/11111111", "http://localhost:8790", "POST"), env, fakes().deps)).status, 405);
});

test("the handler never logs", () => {
  for (const f of ["index.js", "trim.js", "number.js"]) assert.doesNotMatch(readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8"), /console\./);
});

const RAW = new URL("./fixtures/raw/", import.meta.url);
test("recorded USPTO records for Josh's patents trim cleanly", { skip: !existsSync(RAW) && "no recorded fixtures (run tools/record-fixtures.sh)" }, () => {
  for (const f of readdirSync(RAW).filter((x) => x.endsWith(".json"))) {
    const r = JSON.parse(readFileSync(new URL(f, RAW))).patentFileWrapperDataBag?.[0];
    assert.ok(r, `${f}: no record`);
    const t = trim(r);
    assert.equal(t.patent, f.replace(".json", ""), f);
    assert.ok(t.filed && t.granted && t.term_start.date, f);
  }
});
