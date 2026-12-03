// The scorer page: reads framework data from #dd-data, keeps one state object, and redraws.
// Scoring lives in rules.js; state-to-rules mapping in model.js. Nothing leaves the tab.
import { SCALES, gap, gap_status } from "./rules.js";
import { DISPLAY_ORDER, RUBRIC_DIMENSIONS, emptyState, stagesFor, assess, byRpv, itemKeys, minimumsFor, rolesFor } from "./model.js";
import { labels, memo, toSaved, fromSaved, saveName } from "./memo.js";
import { toQuery } from "./requests.js";
import { benchOptions, newSpec, pickBench } from "./specs.js";
import { exampleOf, exampleState, fundingUrl } from "./examples.js";

const DATA = JSON.parse(document.getElementById("dd-data").textContent);
const FW = DATA.dimensions;
const LADDER = DATA.ladder;
const GRADES = DATA.evidence.grades;
let state = emptyState(LADDER);
let clean = JSON.stringify(state);  // state as last saved, loaded, or started; leaving with changes asks first
const PREVIEW = !!document.querySelector(".preview");

const $ = (s) => document.querySelector(s);
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const STATUS = { met: "Meets", conditions: "With conditions", not_met: "Does not meet", incomplete: "Incomplete",
  not_applicable: "Not applicable", not_checked: "Not checked" };
const REASON = { shortfall: "Below the stage minimum", claim_only: "Meets the minimum on claimed evidence only",
  key_person: "Key-person dependence: one person holds critical, undocumented knowledge" };
const { levelText, name, itemName } = labels(DATA);
const GROUP = { product_safety: "Product safety", emc: "Electromagnetic compatibility", materials: "Materials and environment", medical: "Medical and diagnostics" };

// ---------------------------------------------------------------- formatting

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const list = (xs) => xs.length <= 2 ? xs.join(" and ") : `${xs.slice(0, -1).join(", ")}, and ${xs.at(-1)}`;

function opts(values, selected, blank) {
  const o = blank ? [`<option value=""${selected == null || selected === "" ? " selected" : ""}>${esc(blank)}</option>`] : [];
  for (const [v, label] of values) o.push(`<option value="${esc(v)}"${String(selected) === String(v) ? " selected" : ""}>${esc(label)}</option>`);
  return o.join("");
}
const gradeOpts = (sel) => opts(GRADES.map((g) => [g.key, g.name]), sel || "claimed");
const levelOpts = (d, sel) => opts(Object.entries(FW[d].levels).map(([k, v]) => [k, `${k}: ${v}`]), sel, "Not scored");

// ---------------------------------------------------------------- notes, rationale, and level help
// Every caveat and assumption behind a score is shown: as a visible note, or as mouse-over text
// with the same words in a details block for touch screens (Josh, 2026-12-03).

const rationale = (d, st = state.stage) => LADDER.rationale?.[d]?.[st] ?? "";
const stageNote = (st = state.stage) => LADDER.stage_notes?.[st] ?? "";
const SHORT = { technology: "TRL", manufacturing: "MRL" };
const FAMILIES = [["instrument", "Instrument"], ["diagnostic", "Diagnostic or assay"], ["material", "Material or process"]];

// A caveat shared by every dimension in the section is shown once, unlabeled.
function notes(...ds) {
  const by = new Map();
  for (const d of ds) for (const c of FW[d].caveats || []) by.set(c, [...(by.get(c) || []), d]);
  if (!by.size) return "";
  return `<div class="notes"><span class="h">Notes and assumptions</span><ul>${[...by].map(([c, owners]) =>
    `<li>${ds.length > 1 && owners.length < ds.length ? `<b>${esc(owners.map((d) => SHORT[d] ?? name(d)).join(", "))}.</b> ` : ""}${esc(c)}</li>`).join("")}</ul></div>`;
}

function levelTip(d, level) {
  const ex = FW[d].level_examples?.[level];
  if (level == null || !ex) return "";
  return [`${levelText(d, level)}: ${FW[d].levels[level]}`, ...FAMILIES.map(([k, n]) => `${n}: ${ex[k]}`)].join("\n");
}

function examplesTable(d) {
  const ex = FW[d].level_examples;
  if (!ex) return "";
  return `<details><summary>What each ${esc(SHORT[d] ?? "level")} looks like</summary><p class="sub">Guidance for placing a score, not part of the scale. Hover over a selected level for the same text.</p>
    <div class="tw"><table class="ex"><thead><tr><th>Level</th>${FAMILIES.map(([, n]) => `<th>${n}</th>`).join("")}</tr></thead><tbody>
    ${Object.entries(ex).map(([lvl, f]) => `<tr><td><b>${esc(levelText(d, Number(lvl)))}</b><small>${esc(FW[d].levels[lvl])}</small></td>${FAMILIES.map(([k]) => `<td>${esc(f[k])}</td>`).join("")}</tr>`).join("")}
    </tbody></table></div></details>`;
}

// ---------------------------------------------------------------- setup

function renderSetup() {
  $("#company").value = state.company;
  $("#lens").innerHTML = Object.entries(LADDER.lenses).map(([k, l]) =>
    `<label class="opt"><input type="radio" name="lens" value="${k}" data-k="lens"${state.lens === k ? " checked" : ""}> ${esc(l.name)}</label>`).join("");
  $("#stage").innerHTML = opts(stagesFor(LADDER, state.lens).map((s) => [s, LADDER.stages[s].name]), state.stage);
  $("#stage-note").innerHTML = `Verdicts read: ${esc(Object.values(LADDER.lenses[state.lens].verdicts).filter((v, i, a) => a.indexOf(v) === i).join(" / "))}${stageNote() ? `<br><b>Note.</b> ${esc(stageNote())}` : ""}`;
  const mins = minimumsFor(state, LADDER), ov = state.overrides[state.stage] || {};
  $("#mins").innerHTML = `<p class="sub">The author's judgment for ${esc(LADDER.stages[state.stage].name)}, not a standard. Change any minimum to match your own bar; bold = changed.</p>
  <div class="tw"><table class="mins"><thead><tr><th>Dimension</th><th>Minimum</th><th>If short</th><th>Why this minimum</th></tr></thead><tbody>${DISPLAY_ORDER.map((d) => {
    const [lo, hi] = SCALES[d], vals = [];
    for (let v = lo; v <= hi; v++) vals.push([v, levelText(d, v)]);
    return `<tr><td${d in ov ? ' class="edited"' : ""}>${esc(name(d))}</td><td><select data-k="min:${d}" data-type="int" aria-label="Minimum for ${esc(name(d))}">${opts(vals, mins[d], "Not checked")}</select></td>
      <td>${(LADDER.editable_roles || []).includes(d)
        ? `<select data-k="role:${d}" aria-label="If ${esc(name(d))} is short"${state.roles[d] ? ' class="edited"' : ""}>${opts([["gate", "Does not meet"], ["condition", "With conditions"]], rolesFor(state, LADDER)[d])}</select>`
        : `<small>${rolesFor(state, LADDER)[d] === "gate" ? "Does not meet" : "With conditions"}</small>`}</td>
      <td class="why">${rationale(d) ? esc(rationale(d)) : '<i class="muted">Rationale not yet written.</i>'}</td></tr>`;
  }).join("")}</tbody></table></div>
  ${Object.keys(ov).length ? `<button type="button" class="ghost" id="mins-reset">Reset to the ${esc(LADDER.stages[state.stage].name)} defaults</button>` : ""}`;
}

// ---------------------------------------------------------------- entry

function evidenceSel(k, sel, label) {
  return `<div><label class="h">${label}</label><select data-k="${k}" aria-label="${label}">${gradeOpts(sel)}</select></div>`;
}

function belowNote(d, level) {
  const min = minimumsFor(state, LADDER)[d];
  if (level == null || min == null) return "";
  const g = gap(level, min);
  return g > 0 ? `<span class="below">${g} below the minimum (${gap_status(g)})</span>` : "";
}

const LIB = DATA.specs;
const short = (t, n = 90) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);

function renderSpecAudit() {
  const groups = benchOptions(LIB, state.spec_category);
  const pickOpts = groups.length ? `<option value="">Pick a benchmark</option>${groups.map((g) => `<optgroup label="${esc(g.label)}">${
    g.items.map((x) => `<option value="${esc(x.ref)}">${esc(short(x.text))}</option>`).join("")}</optgroup>`).join("")}`
    : `<option value="">${state.spec_category ? "No stated values in this category" : "Choose a category first"}</option>`;
  const rows = state.specs.map((r, i) => `<div class="item">
    <div class="top"><div><label class="h" for="sp-${r.id}-spec">Headline spec ${i + 1}</label>
      <input type="text" id="sp-${r.id}-spec" data-k="sp:${r.id}:spec" value="${esc(r.spec)}" placeholder="e.g. limit of detection, throughput, unit cost"></div>
      <button type="button" class="x" data-remove="sp:${r.id}" aria-label="Remove headline spec ${i + 1}">Remove</button></div>
    <div class="row">
      <div><label class="h" for="sp-${r.id}-claimed">Claimed value</label><input type="text" id="sp-${r.id}-claimed" data-k="sp:${r.id}:claimed" value="${esc(r.claimed)}"></div>
      <div><label class="h" for="sp-${r.id}-demo">Demonstrated value</label><input type="text" id="sp-${r.id}-demo" data-k="sp:${r.id}:demonstrated" value="${esc(r.demonstrated)}" placeholder="What the data shown supports"></div>
      ${evidenceSel(`sp:${r.id}:evidence`, r.evidence, "Evidence for the demonstrated value")}
    </div>
    <div class="row">
      <div><label class="h" for="sp-${r.id}-pick">Benchmark from the library</label><select id="sp-${r.id}-pick" data-k="sp:${r.id}:pick">${pickOpts}</select></div>
      <div><label class="h" for="sp-${r.id}-bv">Benchmark value</label><input type="text" id="sp-${r.id}-bv" data-k="sp:${r.id}:bench_value" value="${esc(r.bench_value)}"></div>
      <div><label class="h" for="sp-${r.id}-bs">Benchmark source</label><input type="text" id="sp-${r.id}-bs" data-k="sp:${r.id}:bench_source" value="${esc(r.bench_source)}">
        ${r.bench_url ? `<div class="def"><a href="${esc(r.bench_url)}" target="_blank" rel="noopener">Open the source</a></div>` : ""}</div>
    </div></div>`).join("");
  return `<h3 id="spec-audit">Headline spec audit</h3>
    <p class="sub">For each headline specification, record what the company claims, what its data shows, and the evidence behind it, then set it against a sourced benchmark from the <a href="specs.html">spec library</a> or one of your own. A pick copies the value and source into the row. The audit informs the TRL and the memo; it does not change a score.</p>
    <div class="row"><div><label class="h" for="sp-cat">Benchmark category</label><select id="sp-cat" data-k="spcat">${
      opts(LIB.categories.map((c) => [c.key, c.name]), state.spec_category, "Choose a category")}</select></div></div>
    <div class="items" id="sp-items">${rows || '<p class="muted">No headline specs yet.</p>'}</div>
    <div class="adders"><button type="button" id="add-sp">Add a headline spec</button></div>`;
}

function renderElements() {
  const keys = itemKeys(state.elements, "Element");
  const tags = FW.technology.element_tags;
  const items = state.elements.map((e, i) => `<div class="item">
    <div class="top"><div><label class="h" for="el-${e.id}-name">Critical element ${i + 1}</label>
      <input type="text" id="el-${e.id}-name" data-k="el:${e.id}:name" value="${esc(e.name)}" placeholder="${esc(keys[i])}: e.g. detection optics, cartridge, coating process"></div>
      <button type="button" class="x" data-remove="el:${e.id}" aria-label="Remove ${esc(keys[i])}">Remove</button></div>
    <div class="row">
      <div><label class="h">Technology readiness (TRL)</label><select data-k="el:${e.id}:trl" data-type="int" aria-label="TRL for ${esc(keys[i])}" title="${esc(levelTip("technology", e.trl))}">${levelOpts("technology", e.trl)}</select>
        <div class="def">${belowNote("technology", e.trl)}</div></div>
      ${evidenceSel(`el:${e.id}:trl_ev`, e.trl_ev, "TRL evidence")}
      <div><label class="h">Manufacturing readiness (MRL)</label><select data-k="el:${e.id}:mrl" data-type="int" aria-label="MRL for ${esc(keys[i])}" title="${esc(levelTip("manufacturing", e.mrl))}">${levelOpts("manufacturing", e.mrl)}</select>
        <div class="def">${belowNote("manufacturing", e.mrl)}</div></div>
      ${evidenceSel(`el:${e.id}:mrl_ev`, e.mrl_ev, "MRL evidence")}
    </div>
    <div class="row">
      <div><label class="h">Architecture</label><select data-k="el:${e.id}:architecture">${opts(tags.architecture.map((t) => [t, cap(t.replaceAll("_", " "))]), e.architecture, "Not set")}</select></div>
      <div><label class="h">Make, buy, or partner</label><select data-k="el:${e.id}:sourcing">${opts(tags.sourcing.map((t) => [t, cap(t)]), e.sourcing, "Not set")}</select></div>
      <div><label class="h">&nbsp;</label><label class="check"><input type="checkbox" data-k="el:${e.id}:oem"${e.oem ? " checked" : ""}> Depends on a third-party OEM module</label></div>
    </div></div>`).join("");
  return `<section class="dim" id="dim-elements"><h2>Technology and manufacturing readiness</h2>
    <p class="sub">List the critical elements: the parts of the product that must work for it to work. Each gets a TRL (NASA scale, 1 to 9) and an MRL (DoD scale, 1 to 10). The lowest element sets each dimension.</p>
    <div class="items">${items || '<p class="muted">No elements yet.</p>'}</div>
    <div class="adders"><button type="button" id="add-el">Add a critical element</button></div>
    ${renderSpecAudit()}
    ${notes("technology", "manufacturing")}
    ${examplesTable("technology")}${examplesTable("manufacturing")}
    <details><summary>What to look for</summary><ul class="checks">${[...FW.technology.reliability_checks, ...FW.manufacturing.checks].map((c) => `<li>${esc(c)}</li>`).join("")}</ul>
    <p class="sub">${esc(FW.technology.reference)}${FW.technology.reference_url ? ` <a href="${esc(FW.technology.reference_url)}">Read</a>` : ""}<br>${esc(FW.manufacturing.reference)}</p></details></section>`;
}

function renderRubric(d) {
  const fw = FW[d], r = state.rubrics[d];
  return `<section class="dim" id="dim-${d}"><h2>${esc(fw.name)}${fw.status === "draft" ? '<span class="chip draft">draft anchors</span>' : ""}</h2>
    <div class="rubric" role="radiogroup" aria-label="${esc(fw.name)}">${Object.entries(fw.anchors).map(([k, v]) =>
      `<label><input type="radio" name="rb-${d}" value="${k}" data-k="rb:${d}:level" data-type="int"${String(r.level) === k ? " checked" : ""}><b>${k}</b><span>${esc(v)}</span></label>`).join("")}</div>
    <div class="adders"><div>${evidenceSel(`rb:${d}:evidence`, r.evidence, "Evidence for this score")}</div>
      ${r.level != null ? `<button type="button" class="x" data-clear="${d}">Clear score</button>` : ""}<div class="def">${belowNote(d, r.level)}</div></div>
    ${notes(d)}
    <details><summary>What to look for</summary><ul class="checks">${fw.checks.map((c) => `<li>${esc(c)}</li>`).join("")}</ul>
    ${fw.disclaimer ? `<p class="sub">${esc(fw.disclaimer)}</p>` : ""}</details></section>`;
}

function renderTeam() {
  const fw = FW.team, keys = itemKeys(state.team, "Capability");
  const used = new Set(state.team.map((c) => c.name));
  const cov = fw.coverage.map((c) => [c.key, cap(c.key)]);
  const items = state.team.map((c, i) => `<div class="item">
    <div class="top"><div><label class="h" for="tm-${c.id}-name">Capability</label>
      <input type="text" id="tm-${c.id}-name" data-k="tm:${c.id}:name" value="${esc(c.name)}" placeholder="${esc(keys[i])}"></div>
      <button type="button" class="x" data-remove="tm:${c.id}" aria-label="Remove ${esc(keys[i])}">Remove</button></div>
    <div class="row">
      <div><label class="h">Coverage</label><select data-k="tm:${c.id}:coverage" aria-label="Coverage for ${esc(keys[i])}">${opts(cov, c.coverage, "Not scored")}</select>
        <div class="def">${belowNote("team", c.coverage ? { gap: 1, thin: 2, covered: 3 }[c.coverage] : null)}</div></div>
      ${evidenceSel(`tm:${c.id}:evidence`, c.evidence, "Evidence")}
      <div><label class="h">&nbsp;</label><label class="check"><input type="checkbox" data-k="tm:${c.id}:key_person"${c.key_person ? " checked" : ""}> Key-person dependence</label></div>
    </div></div>`).join("");
  return `<section class="dim" id="dim-team"><h2>${esc(fw.name)}${fw.status === "draft" ? '<span class="chip draft">draft</span>' : ""}</h2>
    <p class="sub">The capabilities the next milestone needs, against the people who hold them. The weakest capability sets the dimension.</p>
    <dl class="legend">${fw.coverage.map((c) => `<dt>${esc(c.key)}</dt><dd>${esc(c.definition)}</dd>`).join("")}</dl>
    <div class="items">${items || '<p class="muted">No capabilities yet.</p>'}</div>
    <div class="adders"><select id="tm-suggest" aria-label="Suggested capability"><option value="">Choose a suggested capability</option>${fw.suggested_capabilities.filter((s) => !used.has(s)).map((s) => `<option>${esc(s)}</option>`).join("")}</select>
      <button type="button" id="add-tm-suggest">Add</button><button type="button" class="ghost" id="add-tm">Add your own</button></div>
    <p class="sub">${esc(fw.key_person_dependence)}</p>${notes("team")}</section>`;
}

function renderRegulatory() {
  const fw = FW.regulatory, statuses = fw.statuses.map((s) => [s.key, cap(s.key.replace("_", " "))]);
  const groups = {};
  for (const s of fw.standards) (groups[s.group] ||= []).push(s);
  return `<section class="dim" id="dim-regulatory"><h2>${esc(fw.name)}${fw.status === "draft" ? '<span class="chip draft">draft</span>' : ""}</h2>
    <p class="sub">Tick only the standards that apply. Each one is scored from not identified (0) to certified (3). ${rolesFor(state, LADDER).regulatory === "gate" ? 'You made this a gate: a shortfall reads "does not meet".' : 'By default a shortfall here reads "with conditions", as a risk or timeline item. To make it a gate for this deal, change "If short" in the stage minimums.'}</p>
    <dl class="legend">${fw.statuses.map((s) => `<dt>${s.level} ${esc(s.key.replace("_", " "))}</dt><dd>${esc(s.definition)}</dd>`).join("")}</dl>
    ${Object.entries(groups).map(([g, list]) => `<div class="stdgroup"><div class="h">${esc(GROUP[g] || g)}</div>${list.map((s) => {
      const st = state.regulatory[s.key] || {};
      return `<div class="std"><label class="check"><input type="checkbox" data-k="rg:${s.key}:applies"${st.applies ? " checked" : ""}> <b>${esc(s.name)}</b></label>
        <div class="what">${esc(s.scope)}. Applies when: ${esc(s.applies_when)}${s.note ? ` <i>${esc(s.note)}${s.note_url ? ` <a href="${esc(s.note_url)}">Source</a>` : ""}</i>` : ""}</div>
        ${st.applies ? `<div class="row"><div><label class="h">Status</label><select data-k="rg:${s.key}:status" aria-label="Status for ${esc(s.name)}">${opts(statuses, st.status, "Not scored")}</select>
          <div class="def">${belowNote("regulatory", st.status ? { not_identified: 0, identified: 1, pretested: 2, certified: 3 }[st.status] : null)}</div></div>
          ${evidenceSel(`rg:${s.key}:evidence`, st.evidence, "Evidence")}</div>` : ""}</div>`;
    }).join("")}</div>`).join("")}
    <p class="sub">${esc(fw.disclaimer)}</p>${notes("regulatory")}</section>`;
}

function renderEntry() {
  $("#entry").innerHTML = [renderElements(), renderRubric("ip"), renderTeam(), renderRubric("customer"),
    renderRubric("software"), renderRegulatory()].join("");
}

// ---------------------------------------------------------------- results

function reasons(result) {
  const out = [];
  const byKey = Object.fromEntries(result.dimensions.map((c) => [c.dimension, c]));
  for (const d of DISPLAY_ORDER) {
    const c = byKey[d];
    const one = !["technology", "manufacturing", "team", "regulatory"].includes(d);
    if (c.below.length) {
      const what = one ? levelText(d, c.level) : list(c.below.map((b) => `${itemName(d, b.key)} (${levelText(d, b.level)})`));
      out.push(`<b>${esc(name(d))}</b>: ${esc(what)} below the minimum of ${esc(levelText(d, c.minimum))}${c.role === "condition" ? " (a condition, not a gate)" : ""}.`);
    }
    if (c.claim_only.length)
      out.push(`<b>${esc(name(d))}</b>: meets the minimum on claimed evidence only${one ? "" : ` (${esc(list(c.claim_only.map((k) => itemName(d, k))))})`}.`);
    if (c.status === "incomplete") {
      const empty = c.unscored.length === 1 && c.unscored[0] === d;
      out.push(`<b>${esc(name(d))}</b>: ${empty ? (one ? "not scored yet" : "nothing entered yet") : `not scored yet (${esc(list(c.unscored.map((k) => itemName(d, k))))})`}.`);
    }
  }
  return out;
}

function renderVerdict(a) {
  const lens = LADDER.lenses[state.lens], r = a.result;
  const w = r.weakest;
  const weakest = w ? `Weakest link: <b>${esc(name(w.dimension))}</b>${w.key && w.key !== w.dimension ? `, ${esc(itemName(w.dimension, w.key))}` : ""}, ${w.shortfall} below the minimum.` : "";
  const rs = reasons(r);
  $("#verdict").innerHTML = `<div class="verdict st-${r.verdict}">
    <span class="h">${esc(lens.name)} lens · ${esc(LADDER.stages[state.stage].name)}${state.company ? ` · ${esc(state.company)}` : ""}</span>
    <div class="word">${esc(lens.verdicts[r.verdict])}</div>
    <span class="chip st-${r.verdict}">${STATUS[r.verdict]}</span>
    ${weakest ? `<p style="margin:8px 0 0;font-size:14px">${weakest}</p>` : ""}
    ${rs.length ? `<ul>${rs.map((x) => `<li>${x}</li>`).join("")}</ul>` : ""}
    <div class="focus">Memo focus for this lens: ${esc(lens.memo_focus)}</div></div>`;
}

function renderProfile(a) {
  const byKey = Object.fromEntries(a.result.dimensions.map((c) => [c.dimension, c]));
  $("#profile").innerHTML = DISPLAY_ORDER.map((d) => {
    const c = byKey[d], [lo, hi] = SCALES[d], pos = (v) => ((v - lo) / (hi - lo)) * 100;
    const ticks = [];
    for (let v = lo; v <= hi; v++) ticks.push(`<span class="tk" style="left:${pos(v)}%"></span>`);
    const min = c.minimum, lvl = c.level, shown = c.status !== "not_applicable";
    const band = shown && lvl != null && min != null && lvl < min ? `<span class="gapband" style="left:${pos(lvl)}%;width:${pos(min) - pos(lvl)}%"></span>` : "";
    const tip = `${name(d)}: ${c.status === "not_applicable" ? "no standard applies" : levelText(d, lvl)}${min != null ? `; minimum ${levelText(d, min)}` : "; not checked at this stage"}${c.weakest && c.weakest !== d ? `; weakest: ${itemName(d, c.weakest)}` : ""}; ${STATUS[c.status].toLowerCase()}${min != null && rationale(d) ? `\nWhy this minimum: ${rationale(d)}` : ""}`;
    return `<div class="prow st-${c.status}" title="${esc(tip)}">
      <span class="pname">${esc(name(d))}</span><span class="pval">${shown ? esc(levelText(d, lvl)) : "n/a"}${min != null && shown ? ` / min ${esc(levelText(d, min))}` : ""}</span>
      <div class="pbar"><span class="track">${ticks.join("")}${band}${min != null && shown ? `<span class="min" style="left:${pos(min)}%"></span>` : ""}${shown && lvl != null ? `<span class="dot" style="left:${pos(lvl)}%"></span>` : ""}
        <span class="end" style="left:-4px">${lo}</span><span class="end" style="right:-4px">${hi}</span></span>
        <span class="chip st">${STATUS[c.status]}</span></div></div>`;
  }).join("");
}

function pi(k, v, label) {
  return `<select class="pi" data-k="${k}" data-type="int" aria-label="${label}">${opts([1, 2, 3, 4, 5].map((n) => [n, n]), v, "-")}</select>`;
}

function renderRisks(a) {
  const dimOpts = (sel) => opts(DISPLAY_ORDER.map((d) => [d, name(d)]), sel, "General");
  const rows = byRpv([...a.risks.proposed, ...a.risks.user]).map((r) => {
    const tierChip = `<span class="chip t-${r.tier}">${r.tier}</span>`;
    if (r.source === "proposed") {
      const k = `rs:${r.id}`;
      const what = r.key === r.dimension ? name(r.dimension) : itemName(r.dimension, r.key);
      const why = r.reason === "shortfall" ? `${REASON.shortfall}: ${r.gap} short (${r.gap_status})` : REASON[r.reason];
      return `<tr><td>${tierChip}</td><td><b>${esc(what)}</b><small>Proposed</small></td><td>${esc(name(r.dimension))}</td><td>${esc(why)}</td>
        <td>${pi(`${k}:p`, r.probability, `Probability for ${what}`)}</td><td>${pi(`${k}:i`, r.impact, `Impact for ${what}`)}</td><td class="n">${r.rpv ?? "-"}</td><td></td></tr>`;
    }
    const k = `ur:${r.id}`;
    return `<tr><td>${tierChip}</td><td><input type="text" id="ur-${r.id}-title" data-k="${k}:title" value="${esc(r.title)}" placeholder="Describe the risk" aria-label="Risk"><small>Added</small></td>
      <td><select data-k="${k}:dimension" aria-label="Dimension">${dimOpts(r.dimension)}</select></td>
      <td><input type="text" id="ur-${r.id}-mitigation" data-k="${k}:mitigation" value="${esc(r.mitigation)}" placeholder="Mitigation or condition" aria-label="Mitigation"></td>
      <td>${pi(`${k}:p`, r.probability, "Probability")}</td><td>${pi(`${k}:i`, r.impact, "Impact")}</td><td class="n">${r.rpv ?? "-"}</td>
      <td><button type="button" class="x" data-remove="ur:${r.id}" aria-label="Remove risk">Remove</button></td></tr>`;
  });
  const t = DATA.risk.thresholds;
  $("#risks").innerHTML = `<div class="tw"><table class="risks"><thead><tr><th>Tier</th><th>Risk</th><th>Dimension</th><th>Why / mitigation</th><th>P</th><th>I</th><th class="n">RPV</th><th></th></tr></thead>
    <tbody>${rows.join("") || '<tr><td colspan="8" class="muted">No risks yet. Shortfalls and claim-only scores appear here as you score.</td></tr>'}</tbody></table></div>
    <div class="adders"><button type="button" id="add-risk">Add a risk</button><span class="sub">Tiers: low under ${t.medium}, medium ${t.medium} to ${t.high - 1}, high ${t.high} to ${t.critical - 1}, critical ${t.critical} and up.</span></div>`;
}

function renderRiskScales() {
  const block = (title, m) => `<h3>${title}</h3><dl class="legend">${Object.entries(m).map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join("")}</dl>`;
  $("#risk-scales").innerHTML = block("Probability", DATA.risk.probability) + block("Impact", DATA.risk.impact);
}

// ---------------------------------------------------------------- memo

const today = () => new Date().toLocaleDateString("en-CA");  // YYYY-MM-DD in the reader's time zone

function renderMemo() {
  const m = memo(state, DATA, today());
  const list = (sec) => sec.items.length ? `<ul>${sec.items.map((x) => `<li><span class="tag">${esc(x.tag)}</span> <b>${esc(x.what)}</b>: ${esc(x.text)}</li>`).join("")}${sec.more ? `<li class="more">and ${sec.more} more in the full assessment</li>` : ""}</ul>`
    : `<p class="none">${esc(sec.empty)}</p>`;
  const r = m.risks;
  $("#memo").innerHTML = `<article class="sheet sv-${m.status}" aria-label="Memo preview">
    <header><div><span class="h">Technical due diligence memo${PREVIEW ? " · draft rubric" : ""}${m.fictional ? ' · <span class="chip fict">Fictional example</span>' : ""}</span><div class="co">${esc(m.company)}</div></div>
      <div class="meta">${esc(m.lens)} lens<br>${esc(m.stage)}<br>${esc(m.date)}</div></header>
    <div class="mv"><span class="word">${esc(m.word)}</span><span class="chip st-${m.status}">${STATUS[m.status]}</span>
      ${m.weakest ? `<span class="wl">Weakest link: <b>${esc(m.weakest)}</b></span>` : ""}</div>
    <div class="mtw"><table class="mt"><thead><tr><th>Dimension</th><th>Level</th><th>Minimum</th><th>Lowest evidence</th><th>Status</th></tr></thead><tbody>
      ${m.rows.map((x) => `<tr class="st-${x.status}"><td>${esc(x.name)}</td><td>${esc(x.level)}</td><td>${esc(x.minimum)}</td><td>${esc(x.evidence)}</td><td><span class="chip st">${STATUS[x.status]}</span></td></tr>`).join("")}</tbody></table></div>
    ${m.sections.map((sec) => `<section><h4>${esc(sec.title)}</h4><p class="intro">${esc(sec.intro)}</p>${list(sec)}</section>`).join("")}
    ${m.specs.length ? `<section><h4>Headline specs</h4><div class="mtw"><table class="mt"><thead><tr><th>Spec</th><th>Claimed</th><th>Demonstrated</th><th>Evidence</th><th>Benchmark</th></tr></thead><tbody>
      ${m.specs.map((x) => `<tr><td>${esc(x.spec)}</td><td>${esc(x.claimed)}</td><td>${esc(x.demonstrated)}</td><td>${esc(x.evidence)}</td><td>${esc(x.benchmark)}${x.source ? `<br><span class="intro">${x.url ? `<a href="${esc(x.url)}">${esc(x.source)}</a>` : esc(x.source)}</span>` : ""}</td></tr>`).join("")}</tbody></table></div></section>` : ""}
    <section><h4>Top risks</h4>${r.top.length ? `<div class="mtw"><table class="mt"><thead><tr><th>Tier</th><th>Risk</th><th>Dimension</th><th class="n">P x I</th><th>Why / mitigation</th></tr></thead><tbody>
      ${r.top.map((x) => `<tr><td><span class="chip t-${x.tier}">${x.tier}</span></td><td>${esc(x.what)}</td><td>${esc(x.dimension)}</td><td class="n">${x.p} x ${x.i} = ${x.rpv}</td><td>${esc(x.why)}</td></tr>`).join("")}</tbody></table></div>` : '<p class="none">No risks scored yet.</p>'}
      ${r.more || r.unscored ? `<p class="intro">${[r.more ? `${r.more} more scored` : "", r.unscored ? `${r.unscored} not yet scored` : ""].filter(Boolean).join("; ")}: see the full assessment.</p>` : ""}</section>
    <footer>${m.notes.map((n) => `<p>${esc(n)}</p>`).join("")}<p>Rubric and guide by Joshua Ritchey.</p></footer></article>`;
  return m;
}

let memoTitle = null;
addEventListener("beforeprint", () => {
  const m = renderMemo();
  memoTitle = document.title;
  document.title = `${m.company} technical diligence memo ${m.date}`;  // the PDF's default file name
});
addEventListener("afterprint", () => { if (memoTitle) document.title = memoTitle; });

// ---------------------------------------------------------------- save and load (local files only)

function say(msg, bad = false) {
  const el = $("#io-status");
  el.textContent = msg;
  el.classList.toggle("bad", bad);
}

function save() {
  const blob = new Blob([JSON.stringify(toSaved(state, new Date().toISOString()), null, 2)], { type: "application/json" });
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: saveName(state, today()) });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  clean = JSON.stringify(state);
  say(`Saved as ${a.download}. Load it here later to pick up where you left off.`);
}

async function load(file) {
  try {
    const next = fromSaved(JSON.parse(await file.text()), DATA);
    if (dirty() && !confirm("Replace what you have entered with this file?")) return say("");
    state = next;
    clean = JSON.stringify(state);
    render();
    say(`Loaded ${file.name}.`);
  } catch (err) {
    say(err instanceof SyntaxError ? `${file.name} is not readable JSON.` : err.message, true);
  }
}

const dirty = () => JSON.stringify(state) !== clean;
addEventListener("beforeunload", (e) => { if (dirty()) e.preventDefault(); });

// ---------------------------------------------------------------- render with focus kept

function keepFocus(fn) {
  const el = document.activeElement, k = el?.dataset?.k, id = el?.id, sel = el && "selectionStart" in el ? [el.selectionStart, el.selectionEnd] : null;
  const val = el?.type === "radio" ? el.value : null;
  fn();
  let back = id ? document.getElementById(id) : null;
  if (!back && k) back = [...document.querySelectorAll(`[data-k="${CSS.escape(k)}"]`)].find((n) => val == null || n.value === val);
  if (back && back !== document.activeElement) {
    back.focus({ preventScroll: true });
    if (sel && back.setSelectionRange) try { back.setSelectionRange(...sel); } catch { /* not a text field */ }
  }
}

// A loaded example says so above the setup, in the verdict, and in the memo, however it has been edited.
function renderExampleNote() {
  const ex = exampleOf(state, DATA);
  $("#example-note").innerHTML = ex ? `<p class="callout"><span class="chip fict">Fictional</span> <b>Worked example: ${esc(ex.name)}.</b>
    The company, its figures, and its findings are invented to show how the scorer reads. Start over to assess your own company.</p>` : "";
}

// Investor and founder lenses: open the Funding Map with the technology readiness, domains, and state filled in.
function renderFunding(a) {
  const F = DATA.funding, trl = a.result.dimensions.find((c) => c.dimension === "technology").level;
  const url = fundingUrl(state, DATA, trl);
  if (!url) { $("#funding").innerHTML = ""; return; }
  $("#funding").innerHTML = `<div class="fund"><span class="h">Non-dilutive funding</span>
    <div class="cols">${Object.entries(F.domains).map(([k, v]) => `<label class="opt"><input type="checkbox" data-k="fd:${k}"${state.funding.domains.includes(k) ? " checked" : ""}> ${esc(v)}</label>`).join("")}</div>
    <label class="h" for="fund-state">State, for state programs</label>
    <select id="fund-state" data-k="fs">${opts(Object.entries(F.states).sort((x, y) => x[1].localeCompare(y[1])), state.funding.state, "Not set (federal programs only)")}</select>
    <p style="margin:8px 0 0"><a href="${esc(url)}" target="_blank" rel="noopener">Open the Funding Map</a> with ${trl == null ? "no TRL yet" : `TRL ${trl} (the weakest element)`}, the domains, and the state above.
    <span class="muted">Nothing else goes in the link.</span></p></div>`;
}

function renderResults() {
  const a = assess(state, DATA);
  renderExampleNote();
  renderVerdict(a);
  renderFunding(a);
  renderProfile(a);
  renderRisks(a);
  renderMemo();
}

function render() {
  keepFocus(() => { renderSetup(); renderEntry(); renderResults(); });
  $("#req-link").href = `requests.html?${requestQuery()}`;
}

// The setup only: never the company name or a score.
function requestQuery() {
  return toQuery({
    lens: state.lens, stage: state.stage, overrides: state.overrides[state.stage] || {},
    standards: Object.entries(state.regulatory).filter(([, r]) => r.applies).map(([k]) => k),
    oem: state.elements.some((e) => e.oem || e.sourcing === "buy" || e.sourcing === "partner"),
  });
}

// ---------------------------------------------------------------- edits

function parse(t) {
  if (t.type === "checkbox") return t.checked;
  if (t.dataset.type === "int") return t.value === "" ? null : Number(t.value);
  return t.value;
}

function apply(k, v) {
  const [kind, id, field] = k.split(":");
  const find = (arr) => arr.find((x) => String(x.id) === id);
  if (kind === "company") state.company = v;
  else if (kind === "lens") {
    state.lens = v;
    const ok = stagesFor(LADDER, v);
    if (!ok.includes(state.stage)) state.stage = ok[0];
  } else if (kind === "stage") state.stage = v;
  else if (kind === "role") {
    if (v === LADDER.roles[id]) delete state.roles[id]; else state.roles[id] = v;
  }
  else if (kind === "min") {
    const base = LADDER.stages[state.stage].minimums[id];
    const ov = (state.overrides[state.stage] ||= {});
    if (v === base) delete ov[id]; else ov[id] = v;
  } else if (kind === "el") find(state.elements)[field] = v;
  else if (kind === "tm") find(state.team)[field] = v;
  else if (kind === "rb") state.rubrics[id][field] = v;
  else if (kind === "rg") (state.regulatory[id] ||= { applies: false, status: null, evidence: "claimed" })[field] = v;
  else if (kind === "rs") {
    // proposal keys contain "|" but never ":"; the field is the last part
    const parts = k.split(":"), f = parts.pop(), key = parts.slice(1).join(":");
    (state.risk_scores[key] ||= {})[f] = v;
  } else if (kind === "ur") find(state.user_risks)[field] = v;
  else if (kind === "spcat") state.spec_category = v;
  else if (kind === "fd") state.funding.domains = Object.keys(DATA.funding.domains).filter((d) => (d === id ? v : state.funding.domains.includes(d)));
  else if (kind === "fs") state.funding.state = v;
  else if (kind === "sp") {
    const i = state.specs.findIndex((x) => String(x.id) === id);
    if (field === "pick") state.specs[i] = pickBench(state.specs[i], LIB, v);
    else {
      state.specs[i][field] = v;
      // a hand-edited benchmark no longer matches the picked source's link
      if (field === "bench_value" || field === "bench_source") state.specs[i].bench_url = "";
    }
  }
}

const isText = (t) => t.tagName === "TEXTAREA" || (t.tagName === "INPUT" && t.type === "text");

document.addEventListener("input", (e) => {
  const t = e.target;
  if (!t.dataset?.k || !isText(t)) return;
  apply(t.dataset.k, parse(t));
  keepFocus(renderResults);
});

document.addEventListener("change", (e) => {
  const t = e.target;
  if (!t.dataset?.k || isText(t)) return;
  apply(t.dataset.k, parse(t));
  render();
});

const newId = () => state.next_id++;

document.addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.remove) {
    const [kind, id] = b.dataset.remove.split(":");
    const arr = { el: "elements", tm: "team", ur: "user_risks", sp: "specs" }[kind];
    state[arr] = state[arr].filter((x) => String(x.id) !== id);
  } else if (b.dataset.clear) state.rubrics[b.dataset.clear].level = null;
  else if (b.id === "add-el") state.elements.push({ id: newId(), name: "", trl: null, trl_ev: "claimed", mrl: null, mrl_ev: "claimed", architecture: "", sourcing: "", oem: false });
  else if (b.id === "add-tm") state.team.push({ id: newId(), name: "", coverage: "", evidence: "claimed", key_person: false });
  else if (b.id === "add-tm-suggest") {
    const s = $("#tm-suggest").value;
    if (!s) return;
    state.team.push({ id: newId(), name: s, coverage: "", evidence: "claimed", key_person: false });
  } else if (b.id === "add-sp") state.specs.push(newSpec(newId()));
  else if (b.id === "add-risk") state.user_risks.push({ id: newId(), title: "", dimension: "", p: null, i: null, mitigation: "" });
  else if (b.id === "mins-reset") delete state.overrides[state.stage];
  else if (b.id === "save" || b.id === "save-2") return save();
  else if (b.id === "load") return $("#load-file").click();
  else if (b.id === "print") return print();
  else if (b.id === "reset") {
    if (!confirm("Clear everything you have entered?")) return;
    state = emptyState(LADDER);
    clean = JSON.stringify(state);
  } else if (b.dataset.example) {
    const ex = DATA.examples.find((x) => x.id === b.dataset.example);
    if (!ex || (dirty() && !confirm("Replace what you have entered with this example?"))) return;
    state = exampleState(ex, DATA);
    clean = JSON.stringify(state);
    say(`Loaded the ${ex.name} example (fictional).`);
    render();
    return $("#setup").scrollIntoView({ block: "start" });
  }
  else return;
  render();
  const focusNew = { "add-el": "#entry .item:last-of-type input[type=text]", "add-tm": "#dim-team .item:last-of-type input[type=text]",
    "add-sp": "#sp-items .item:last-of-type input[type=text]",
    "add-risk": "#risks tbody tr:last-child input[type=text]" }[b.id];
  if (focusNew) {
    // new user risks are unscored, so they sort last
    document.querySelector(focusNew)?.focus();
  }
});

$("#load-file").addEventListener("change", (e) => {
  const f = e.target.files[0];
  e.target.value = "";  // the same file can be loaded again
  if (f) load(f);
});

renderRiskScales();
$("#assumptions").innerHTML = (LADDER.assumptions || []).map((a) => `<li>${esc(a)}</li>`).join("");
const fromHash = DATA.examples.find((x) => location.hash === `#example=${x.id}`);
if (fromHash) {
  state = exampleState(fromHash, DATA);
  clean = JSON.stringify(state);
}
render();
