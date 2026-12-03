// The request-list page: setup controls, the list, copy and print. Logic lives in requests.js.
import { requestList, asText, toQuery, fromQuery } from "./requests.js";
import { stagesFor } from "./model.js";

const DATA = JSON.parse(document.getElementById("dd-data").textContent);
const L = DATA.ladder, FW = DATA.dimensions, R = DATA.requests;
const GROUP = { product_safety: "Product safety", emc: "Electromagnetic compatibility", materials: "Materials and environment", medical: "Medical and diagnostics" };
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

let opts = fromQuery(location.search, DATA);

function renderSetup() {
  $("#lens").innerHTML = Object.entries(L.lenses).map(([k, l]) =>
    `<label class="opt"><input type="radio" name="lens" value="${k}"${opts.lens === k ? " checked" : ""}> ${esc(l.name)}</label>`).join("");
  $("#stage").innerHTML = stagesFor(L, opts.lens).map((s) =>
    `<option value="${s}"${opts.stage === s ? " selected" : ""}>${esc(L.stages[s].name)}</option>`).join("");
  const changed = Object.keys(opts.overrides).length;
  const last = stagesFor(L, opts.lens).at(-1) === opts.stage;
  $("#stage-note").textContent = [changed ? `Uses the ${changed} minimum${changed > 1 ? "s" : ""} you changed in the scorer.` : "",
    opts.next && last ? "This is the last stage for this lens, so there is no next stage to add." : ""].filter(Boolean).join(" ");
  $("#software").checked = opts.software;
  $("#oem").checked = opts.oem;
  $("#next").checked = opts.next;
  const by = {};
  for (const s of FW.regulatory.standards) (by[s.group] ||= []).push(s);
  $("#stds").innerHTML = Object.entries(by).map(([g, list]) => `<div><span class="h">${esc(GROUP[g] ?? g)}</span>${list.map((s) =>
    `<label class="opt" title="${esc(s.applies_when)}"><input type="checkbox" value="${s.key}"${opts.standards.includes(s.key) ? " checked" : ""}> ${esc(s.name)}</label>`).join("")}</div>`).join("");
}

function render() {
  const list = requestList(DATA, opts);
  const next = list.groups.flatMap((g) => g.items).filter((x) => x.next).length;
  $("#summary").innerHTML = `<b>${list.count} requests</b> for ${esc(L.stages[list.stage].name)}, ${esc(L.lenses[list.lens].name.toLowerCase())} view` +
    (next ? `, including ${next} for ${esc(L.stages[list.nextStage].name)}` : "") + ".";
  $("#list").innerHTML = list.groups.map((g, gi) => `<h2>${gi + 1}. ${esc(g.name)}</h2><ol class="req">${g.items.map((x, i) =>
    `<li><span class="no">${gi + 1}.${i + 1}</span><div>${esc(x.ask)}${x.next ? ` <span class="chip draft">${esc(L.stages[list.nextStage].name)}</span>` : ""}<small>${esc(x.why)}</small></div></li>`).join("")}</ol>`).join("");
  $("#notes").innerHTML = `<span class="h">Notes and assumptions</span><ul>${(R.caveats || []).map((c) => `<li>${esc(c)}</li>`).join("")}</ul>`;
  history.replaceState(null, "", `?${toQuery(opts)}`);
  return list;
}

$("#setup").addEventListener("change", (e) => {
  const t = e.target;
  if (t.name === "lens") {
    opts.lens = t.value;
    if (!stagesFor(L, opts.lens).includes(opts.stage)) opts.stage = stagesFor(L, opts.lens)[0];
    opts.overrides = {};  // changed minimums belong to the stage they came from
    renderSetup();
  } else if (t.id === "stage") { opts.stage = t.value; opts.overrides = {}; renderSetup(); }
  else if (t.id === "software" || t.id === "oem" || t.id === "next") { opts[t.id] = t.checked; renderSetup(); }
  else if (t.closest("#stds")) opts.standards = [...document.querySelectorAll("#stds input:checked")].map((x) => x.value);
  render();
});

$("#copy").addEventListener("click", async () => {
  const text = asText(requestList(DATA, opts), DATA);
  try { await navigator.clipboard.writeText(text); $("#copy-status").textContent = "Copied. Paste it into an email or document."; }
  catch { $("#copy-status").textContent = "Copy was blocked by the browser; use Print instead."; }
});

renderSetup();
render();
