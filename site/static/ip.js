// IP quick check: reads the Worker's trimmed USPTO record (worker/src/trim.js) and works out, in the browser,
// the estimated expiry, maintenance-fee standing, the current owner, and whether it matches the company.
// No DOM here, so node tests can run it (tests/js/ip.test.mjs). Estimates only: terminal disclaimers and
// regulatory-review extensions are not checked; the page says so and points to counsel.

const PRE_GATT = "1995-06-08";       // utility applications filed before this may run 17 years from grant
const DESIGN_15 = "2015-05-13";      // design patents filed on or after this run 15 years from grant

// Calendar arithmetic in UTC; an end-of-month date that does not exist (29 Feb, 31 Apr) clamps to the month's last day.
export function addMonths(iso, months) {
  const [y, m, d] = iso.split("-").map(Number);
  const t = y * 12 + (m - 1) + Math.round(months);
  const ny = Math.floor(t / 12), nm = t % 12;
  const last = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate();
  return new Date(Date.UTC(ny, nm, Math.min(d, last))).toISOString().slice(0, 10);
}

export const addYears = (iso, years) => addMonths(iso, years * 12);

export function addDays(iso, days) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// {date, basis, notes[]}; date null when it cannot be estimated.
function fullTerm(rec) {
  const notes = ["Terminal disclaimers are not applied to this date, and regulatory-review extensions are not checked; confirm the term with patent counsel."];
  const type = (rec.type || "").toLowerCase();
  if (!rec.granted) return { date: null, basis: "Not granted", notes: [] };
  if (type.startsWith("design")) {
    const yrs = (rec.filed || "") >= DESIGN_15 ? 15 : 14;
    return { date: addYears(rec.granted, yrs), basis: `${yrs} years from grant (design patent)`, notes };
  }
  if (type.startsWith("reissue")) return { date: null, basis: "A reissue keeps the original patent's term", notes: ["Check the original patent."] };
  const start = rec.term_start?.date || rec.filed;
  if (!start) return { date: null, basis: "No filing date", notes };
  const pta = Number(rec.pta_days) || 0;
  let date = addDays(addYears(start, 20), pta);
  let basis = `20 years from ${rec.term_start?.application && rec.term_start.application !== rec.application
    ? `the earliest US non-provisional filing it claims (${rec.term_start.application}, ${start})` : `filing (${start})`}`
    + (pta ? ` plus ${pta} days of term adjustment` : "");
  if (start < PRE_GATT) {
    const alt = addYears(rec.granted, 17);
    if (alt > date) { date = alt; basis = "17 years from grant (filed before 8 June 1995; the longer term applies)"; }
  }
  if (rec.term_start?.cip) notes.push("A continuation-in-part: the term still runs from the earliest application claimed, but claims to new matter only get the CIP's own filing date as their priority date.");
  if (rec.terminal_disclaimer) notes.push(`A terminal disclaimer appears in the USPTO events (${rec.terminal_disclaimer.date || "date not given"}): the patent may expire with an earlier one.`);
  return { date, basis, notes };
}

// A lapse for nonpayment ends the patent early; the full term is still shown for reference.
export function expiry(rec) {
  const full = fullTerm(rec);
  if (!rec.expired_nonpayment) return full;
  return { date: rec.expired_nonpayment.date, lapsed: true,
    basis: `Lapsed for nonpayment of maintenance fees${full.date ? `; the full term would have run to ${full.date}` : ""}`, notes: [] };
}

// Maintenance fees (utility patents only): due 3.5, 7.5, and 11.5 years after grant, payable from 6 months before;
// a 6-month grace period with surcharge follows; unpaid, the patent expires at 4, 8, or 12 years.
export function maintenance(rec, today) {
  const type = (rec.type || "").toLowerCase();
  if (!rec.granted || type.startsWith("design") || type.startsWith("plant")) return { state: "none", text: "No maintenance fees for this patent type." };
  if (rec.expired_nonpayment) return { state: "expired", text: `Expired for nonpayment of maintenance fees${rec.expired_nonpayment.date ? ` (${rec.expired_nonpayment.date})` : ""}.` };
  const paid = (rec.maintenance || []).length;
  for (const [n, due] of [[1, 3.5], [2, 7.5], [3, 11.5]]) {
    const open = addYears(rec.granted, due - 0.5), dueDate = addYears(rec.granted, due), lapse = addYears(rec.granted, due + 0.5);
    if (paid >= n) continue;
    if (today < open) return { state: "ok", text: `${ordinal(n)} fee not yet payable; window opens ${open}, due ${dueDate}.` };
    if (today <= dueDate) return { state: "due", text: `${ordinal(n)} fee payable now; due ${dueDate}.` };
    if (today <= lapse) return { state: "grace", text: `${ordinal(n)} fee in the surcharge period; the patent lapses ${lapse} if unpaid.` };
    return { state: "check", text: `No record of the ${ordinal(n).toLowerCase()} fee in the USPTO events; check the fee record (it may have lapsed ${lapse}).` };
  }
  return { state: "ok", text: "All three maintenance fees paid." };
}
const ordinal = (n) => ["", "First", "Second", "Third"][n];

const SECURITY = /security|lien|mortgage|collateral/i;
const RELEASE = /release/i;

// The owner of record: assignees of the latest recorded transfer of title (security interests and releases skipped);
// with no recorded transfer, the applicant.
export function owner(rec) {
  const transfers = (rec.assignments || []).filter((a) => !SECURITY.test(a.conveyance || "") && !RELEASE.test(a.conveyance || ""));
  const last = transfers.at(-1);
  if (last && last.assignees?.length) return { names: last.assignees, basis: `Recorded ${last.recorded || "assignment"}${last.conveyance ? `: ${last.conveyance}` : ""}` };
  if (rec.applicant) return { names: [rec.applicant], basis: "Applicant (no recorded assignment)" };
  return { names: [], basis: "No owner of record found" };
}

// Security interests recorded and not followed by a release naming the same party.
export function encumbrances(rec) {
  const out = [];
  for (const a of rec.assignments || []) {
    if (SECURITY.test(a.conveyance || "") && !RELEASE.test(a.conveyance || "")) out.push({ holder: a.assignees.join(", "), recorded: a.recorded });
    if (RELEASE.test(a.conveyance || "")) {
      const by = norm((a.assignors || []).map((x) => x.name).join(" "));
      for (let i = out.length - 1; i >= 0; i--) if (by && sameName(by, norm(out[i].holder))) { out.splice(i, 1); break; }
    }
  }
  return out;
}

const SUFFIX = new Set(["inc", "incorporated", "llc", "l", "ltd", "limited", "corp", "corporation", "co", "company", "gmbh", "ag", "sa", "bv", "nv", "plc", "lp", "llp", "the", "of"]);
export function norm(name) {
  return String(name || "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((w) => w && !SUFFIX.has(w)).join(" ");
}
function sameName(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  const A = new Set(a.split(" ")), B = new Set(b.split(" "));
  const [small, big] = A.size <= B.size ? [A, B] : [B, A];
  return [...small].every((w) => big.has(w));
}

// "match" | "different" | "unknown" (no company name or no owner).
export function ownerMatch(rec, company) {
  const c = norm(company);
  const names = owner(rec).names.map(norm).filter(Boolean);
  if (!c || !names.length) return "unknown";
  return names.some((n) => sameName(n, c)) ? "match" : "different";
}

export function espacenet(patent) {
  return `https://worldwide.espacenet.com/patent/search?q=pn%3DUS${encodeURIComponent(patent)}`;
}

// One row per patent for the page and for tests.
export function summarize(rec, company, today) {
  return { patent: rec.patent, title: rec.title, status: rec.status, owner: owner(rec), match: ownerMatch(rec, company),
    encumbrances: encumbrances(rec), expiry: expiry(rec), maintenance: maintenance(rec, today),
    family: rec.family || { parents: [], children: [] }, espacenet: espacenet(rec.patent) };
}

// Entries split on new lines, semicolons, or a comma followed by a space ("US 12,140,520 B2, 9953588");
// thousands commas have no space after them. Repeats dropped.
export function splitNumbers(text) {
  return [...new Set(String(text || "").split(/[\n;]+|,\s+/).map((x) => x.trim()).filter(Boolean))];
}
