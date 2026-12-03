// One ODP Patent File Wrapper record (patentFileWrapperDataBag[0]) -> the summary the browser needs.
// Field names follow the ODP file-wrapper JSON; every read is defensive, because sections can be missing.
// Kept: status, dates, type, term adjustment, the term start (earliest US non-provisional filing claimed),
// recorded assignments, the US continuity family, maintenance-fee and terminal-disclaimer events.
// Dropped: inventors' addresses, correspondence, attorneys, documents, and everything else.

const TYPES = { UTL: "Utility", DES: "Design", PLT: "Plant", REI: "Reissue" };
const MAINT = /^M\d55[123]$/;                    // maintenance fee payment events (4th, 8th, 12th year; any entity size)
const EXPIRED = /expired.*(non-?payment|maintenance)/i;

const arr = (x) => (Array.isArray(x) ? x : []);
const date = (s) => (typeof s === "string" && /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null);
const text = (s) => (typeof s === "string" ? s.trim() : "");

function isProvisional(p) {
  return p.claimParentageTypeCode === "PRO" || /provisional/i.test(text(p.claimParentageTypeCodeDescriptionText));
}

function relation(p) {
  return text(p.claimParentageTypeCode) || text(p.claimParentageTypeCodeDescriptionText);
}

// 35 U.S.C. 154(a)(2): the term runs from the earliest US non-provisional application the patent claims under
// 120, 121, or 365(c). Provisionals do not count.
function termStart(rec, meta) {
  const own = date(meta.filingDate);
  let start = { date: own, application: text(rec.applicationNumberText), relation: "", cip: false };
  for (const p of arr(rec.parentContinuityBag)) {
    if (isProvisional(p)) continue;
    if (relation(p) === "CIP") start.cip = true;
    const d = date(p.parentApplicationFilingDate);
    if (d && (!start.date || d < start.date)) start = { ...start, date: d, application: text(p.parentApplicationNumberText), relation: relation(p) };
  }
  return start;
}

function family(rec) {
  const parents = arr(rec.parentContinuityBag).map((p) => ({
    application: text(p.parentApplicationNumberText), relation: relation(p), filed: date(p.parentApplicationFilingDate),
    patent: text(p.parentPatentNumber), status: text(p.parentApplicationStatusDescriptionText) }));
  const children = arr(rec.childContinuityBag).map((c) => ({
    application: text(c.childApplicationNumberText), relation: relation(c), filed: date(c.childApplicationFilingDate),
    patent: text(c.childPatentNumber), status: text(c.childApplicationStatusDescriptionText) }));
  return { parents, children };
}

function assignments(rec) {
  return arr(rec.assignmentBag).map((a) => ({
    recorded: date(a.assignmentRecordedDate) || date(a.assignmentReceivedDate),
    conveyance: text(a.conveyanceText),
    reel_frame: text(a.reelAndFrameNumber) || [a.reelNumber, a.frameNumber].filter((x) => x != null).join("/"),
    assignors: arr(a.assignorBag).map((x) => ({ name: text(x.assignorName), executed: date(x.executionDate) })),
    assignees: arr(a.assigneeBag).map((x) => text(x.assigneeNameText)).filter(Boolean),
  })).sort((x, y) => (x.recorded || "").localeCompare(y.recorded || ""));
}

export function trim(rec) {
  const meta = rec?.applicationMetaData || {};
  const events = arr(rec?.eventDataBag);
  const pta = rec?.patentTermAdjustmentData?.adjustmentTotalQuantity;
  const status = text(meta.applicationStatusDescriptionText);
  const exp = events.find((e) => text(e.eventCode) === "EXP." || EXPIRED.test(text(e.eventDescriptionText)));
  const td = events.find((e) => text(e.eventCode) === "DIST" || /terminal disclaimer/i.test(text(e.eventDescriptionText)));
  return {
    patent: text(meta.patentNumber),
    application: text(rec?.applicationNumberText),
    title: text(meta.inventionTitle),
    type: TYPES[text(meta.applicationTypeCode)] || text(meta.applicationTypeLabelName) || "",
    status: { text: status, date: date(meta.applicationStatusDate) },
    filed: date(meta.filingDate),
    granted: date(meta.grantDate),
    applicant: text(meta.firstApplicantName),
    pta_days: Number.isFinite(Number(pta)) && pta !== null && pta !== "" ? Number(pta) : null,
    term_start: termStart(rec || {}, meta),
    assignments: assignments(rec || {}),
    family: family(rec || {}),
    maintenance: events.filter((e) => MAINT.test(text(e.eventCode))).map((e) => ({ date: date(e.eventDate), code: text(e.eventCode) }))
      .sort((a, b) => (a.date || "").localeCompare(b.date || "")),
    expired_nonpayment: exp ? { date: date(exp.eventDate) } : EXPIRED.test(status) ? { date: date(meta.applicationStatusDate) } : null,
    // true only when an event shows one; null means none found, never "none filed"
    terminal_disclaimer: td ? { date: date(td.eventDate) } : null,
    source: "USPTO Open Data Portal, Patent File Wrapper",
  };
}
