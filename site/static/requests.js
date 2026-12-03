// Data-room request list (requests.yaml). No DOM here, so node tests can run it (tests/js/requests.test.mjs).
// A request with `level` is listed once the stage minimum for its dimension reaches that level; `lenses` and
// `when` narrow it further. Regulatory requests are built per applicable standard from the templates.
import { stage_minimums, SCALES } from "./rules.js";
import { DISPLAY_ORDER, stagesFor } from "./model.js";

export const WHEN = ["software", "oem"];

// opts: {lens, stage, standards: [keys], software: bool, oem: bool, next: bool, overrides: {dim: level}}
export function requestList(data, opts) {
  const L = data.ladder, R = data.requests, FW = data.dimensions;
  const order = stagesFor(L, opts.lens);
  const stage = order.includes(opts.stage) ? opts.stage : order[0];
  const nextStage = order[order.indexOf(stage) + 1] || null;
  const mins = stage_minimums(L, stage, opts.overrides || {});
  const nextMins = nextStage ? stage_minimums(L, nextStage, {}) : {};
  const on = { software: opts.software !== false, oem: !!opts.oem };
  const fits = (r) => (!r.lenses || r.lenses.includes(opts.lens)) && (!r.when || on[r.when]);
  // "now" when the minimum reaches the level; "next" when only the next stage's minimum does
  const when = (d, level) => {
    if (level == null || (mins[d] != null && mins[d] >= level)) return "now";
    if (opts.next && nextStage && nextMins[d] != null && nextMins[d] >= level) return "next";
    return null;
  };
  const stdKeys = new Set(opts.standards || []);
  const groups = [];
  for (const d of DISPLAY_ORDER) {
    const items = [];
    for (const r of R.requests[d] || []) {
      const w = fits(r) && when(d, r.level);
      if (w) items.push({ ask: r.ask, why: r.why, next: w === "next" });
    }
    if (d === "regulatory") {
      for (const s of FW.regulatory.standards.filter((x) => stdKeys.has(x.key))) {
        for (const t of R.regulatory_templates) {
          const w = when(d, t.level);
          if (w) items.push({ ask: t.ask.replace("{name}", s.name), why: t.why, next: w === "next", standard: s.key });
        }
      }
    }
    // current-stage requests first, then the next stage's, keeping file order within each
    items.sort((a, b) => a.next - b.next);
    if (items.length) groups.push({ dimension: d, name: FW[d].name, items });
  }
  return { lens: opts.lens, stage, nextStage, groups, count: groups.reduce((n, g) => n + g.items.length, 0) };
}

// Plain text for pasting into an email to the company.
export function asText(list, data, company = "") {
  const L = data.ladder;
  const head = `Data-room request list${company ? `: ${company}` : ""} (${L.stages[list.stage].name}, ${L.lenses[list.lens].name.toLowerCase()} view)`;
  const lines = [head, ""];
  list.groups.forEach((g, gi) => {
    lines.push(`${gi + 1}. ${g.name}`);
    g.items.forEach((x, i) => lines.push(`   ${gi + 1}.${i + 1} ${x.ask}${x.next ? ` (for ${L.stages[list.nextStage].name})` : ""}`));
    lines.push("");
  });
  return lines.join("\n").trimEnd() + "\n";
}

// URL parameters <-> options. Only the setup travels: lens, stage, changed minimums, standards, flags.
// Never the company name or any score.
export function toQuery(opts) {
  const q = new URLSearchParams();
  q.set("lens", opts.lens);
  q.set("stage", opts.stage);
  if (opts.standards?.length) q.set("std", opts.standards.join(","));
  if (opts.software === false) q.set("sw", "0");
  if (opts.oem) q.set("oem", "1");
  if (opts.next) q.set("next", "1");
  // a changed minimum travels as dimension.level; "x" means the reader removed the minimum
  const ov = Object.entries(opts.overrides || {});
  if (ov.length) q.set("min", ov.map(([d, v]) => `${d}.${v ?? "x"}`).join(","));
  return q.toString();
}

export function fromQuery(search, data) {
  const q = new URLSearchParams(search);
  const L = data.ladder;
  const lens = L.lenses[q.get("lens")] ? q.get("lens") : "investor";
  const order = stagesFor(L, lens);
  const stage = order.includes(q.get("stage")) ? q.get("stage") : order[0];
  const known = new Set(data.dimensions.regulatory.standards.map((s) => s.key));
  const standards = (q.get("std") || "").split(",").filter((k) => known.has(k));
  const overrides = {};
  for (const part of (q.get("min") || "").split(",")) {
    const [d, v] = part.split(".");
    if (!DISPLAY_ORDER.includes(d)) continue;
    const n = Number(v);
    if (v === "x") overrides[d] = null;
    else if (v !== "" && Number.isInteger(n) && n >= SCALES[d][0] && n <= SCALES[d][1]) overrides[d] = n;
  }
  return { lens, stage, standards, software: q.get("sw") !== "0", oem: q.get("oem") === "1", next: q.get("next") === "1", overrides };
}
