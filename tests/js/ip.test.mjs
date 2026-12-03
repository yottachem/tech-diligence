// IP quick check logic (site/static/ip.js), on synthetic trimmed records.
import assert from "node:assert/strict";
import { test } from "node:test";
import { addMonths, addYears, expiry, maintenance, owner, ownerMatch, encumbrances, norm, summarize } from "../../site/static/ip.js";

const base = { patent: "11111111", application: "16000001", type: "Utility", filed: "2018-03-01", granted: "2021-02-16", pta_days: 0,
  assignments: [], family: { parents: [], children: [] }, maintenance: [] };

test("calendar arithmetic clamps month ends", () => {
  assert.equal(addMonths("2020-02-29", 12), "2021-02-28");
  assert.equal(addYears("2021-02-16", 3.5), "2024-08-16");
  assert.equal(addMonths("2019-08-31", 6), "2020-02-29");
});

test("utility term: 20 years from the earliest US non-provisional filing, plus PTA", () => {
  assert.equal(expiry(base).date, "2038-03-01");
  assert.equal(expiry({ ...base, pta_days: 100 }).date, "2038-06-09");
  const con = { ...base, term_start: { date: "2016-05-10", application: "15000001", relation: "CON" } };
  assert.equal(expiry(con).date, "2036-05-10");
  assert.match(expiry(con).basis, /15000001/);
  assert.ok(expiry(con).notes[0].includes("Terminal disclaimers"));
  assert.ok(expiry({ ...con, term_start: { ...con.term_start, cip: true } }).notes.some((n) => n.includes("continuation-in-part")));
});

test("pre-1995 filings take the longer of 17 from grant and 20 from filing; design and reissue", () => {
  assert.equal(expiry({ ...base, filed: "1994-01-10", granted: "1998-06-02" }).date, "2015-06-02");
  assert.equal(expiry({ ...base, type: "Design", filed: "2016-01-01", granted: "2018-01-02" }).date, "2033-01-02");
  assert.equal(expiry({ ...base, type: "Design", filed: "2014-01-01", granted: "2016-01-05" }).date, "2030-01-05");
  assert.equal(expiry({ ...base, type: "Reissue" }).date, null);
  assert.equal(expiry({ ...base, granted: null }).basis, "Not granted");
});

test("maintenance windows follow the grant date and the fees on record", () => {
  assert.equal(maintenance(base, "2023-01-01").state, "ok");            // opens 2024-02-16
  assert.equal(maintenance(base, "2024-05-01").state, "due");           // due 2024-08-16
  assert.equal(maintenance(base, "2024-12-01").state, "grace");         // lapses 2025-02-16
  assert.equal(maintenance(base, "2025-06-01").state, "check");
  assert.equal(maintenance({ ...base, maintenance: [{ date: "2024-07-01" }] }, "2025-06-01").state, "ok");
  assert.equal(maintenance({ ...base, expired_nonpayment: { date: "2025-02-16" } }, "2026-01-01").state, "expired");
  assert.equal(maintenance({ ...base, type: "Design" }, "2026-01-01").state, "none");
});

test("owner of record skips security interests; matching ignores corporate suffixes", () => {
  const rec = { ...base, applicant: "Founder Labs LLC", assignments: [
    { recorded: "2019-01-01", conveyance: "ASSIGNMENT OF ASSIGNORS INTEREST", assignors: [{ name: "Doe, Jane" }], assignees: ["Acme Sensors, Inc."] },
    { recorded: "2022-05-01", conveyance: "SECURITY INTEREST", assignors: [{ name: "Acme Sensors, Inc." }], assignees: ["Big Bank N.A."] },
  ] };
  assert.deepEqual(owner(rec).names, ["Acme Sensors, Inc."]);
  assert.equal(ownerMatch(rec, "ACME SENSORS"), "match");
  assert.equal(ownerMatch(rec, "Acme Sensors Corporation"), "match");
  assert.equal(ownerMatch(rec, "Other Co"), "different");
  assert.equal(ownerMatch(rec, ""), "unknown");
  assert.deepEqual(encumbrances(rec), [{ holder: "Big Bank N.A.", recorded: "2022-05-01" }]);
  const released = { ...rec, assignments: [...rec.assignments, { recorded: "2023-01-01", conveyance: "RELEASE BY SECURED PARTY", assignors: [{ name: "Big Bank, N.A." }], assignees: ["Acme Sensors, Inc."] }] };
  assert.deepEqual(encumbrances(released), []);
  assert.deepEqual(owner({ ...base, applicant: "Founder Labs LLC" }).names, ["Founder Labs LLC"]);
  assert.equal(norm("The Regents of the University of California"), "regents university california");
});

test("summarize builds one row with an Espacenet link", () => {
  const row = summarize(base, "x", "2026-12-03");
  assert.equal(row.espacenet, "https://worldwide.espacenet.com/patent/search?q=pn%3DUS11111111");
  assert.equal(row.expiry.date, "2038-03-01");
});

test("patent entries split without breaking thousands commas", async () => {
  const { splitNumbers } = await import("../../site/static/ip.js");
  assert.deepEqual(splitNumbers("US 12,140,520 B2, 9953588\nRE49,123; 9953588\n\n"), ["US 12,140,520 B2", "9953588", "RE49,123"]);
});

test("a lapse for nonpayment replaces the estimated expiry", async () => {
  const { expiry } = await import("../../site/static/ip.js");
  const e = expiry({ type: "Utility", filed: "2011-06-20", granted: "2014-03-25", pta_days: 221, term_start: { date: "2011-06-20" }, expired_nonpayment: { date: "2026-04-27" } });
  assert.equal(e.date, "2026-04-27");
  assert.ok(e.lapsed);
  assert.match(e.basis, /would have run to 2032-01-27/);
});
