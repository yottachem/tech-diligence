// IP quick check page: sends patent numbers (only) to the Worker, one at a time, and renders ip.js summaries.
import { summarize, splitNumbers } from "./ip.js";

const CFG = JSON.parse(document.getElementById("ip-config").textContent);
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const today = () => new Date().toISOString().slice(0, 10);
const MATCH = { match: ["ok", "Matches the company"], different: ["bad", "Different owner"], unknown: ["", "Enter the company to compare"] };
const FEES = { ok: "ok", due: "cond", grace: "bad", check: "cond", expired: "bad", none: "" };

function row(label, html) { return `<tr><th scope="row">${label}</th><td>${html}</td></tr>`; }

function card(n, rec) {
  const s = summarize(rec, $("#company").value, today());
  const [cls, word] = MATCH[s.match];
  const fam = [...s.family.parents.map((p) => ({ ...p, side: "Parent" })), ...s.family.children.map((c) => ({ ...c, side: "Child" }))];
  return `<article class="pat"><h3>US ${esc(s.patent || n)}<small>${esc(s.title)}</small></h3><div class="tw"><table><tbody>
    ${row("Status", `${esc(s.status?.text || "not given")}${s.status?.date ? ` <small>${esc(s.status.date)}</small>` : ""}`)}
    ${row("Owner of record", `${esc(s.owner.names.join("; ") || "none found")} <span class="chip ${cls}">${word}</span><small>${esc(s.owner.basis)}</small>`)}
    ${row("Security interests", s.encumbrances.length ? `<ul>${s.encumbrances.map((e) => `<li>${esc(e.holder)} <small>recorded ${esc(e.recorded || "")}</small></li>`).join("")}</ul>` : "None recorded, or released")}
    ${row("Estimated expiry", `${s.expiry.date ? `<b>${esc(s.expiry.date)}</b>${s.expiry.lapsed ? ' <span class="chip bad">Lapsed</span>' : ""}` : "Not estimated"}<small>${esc(s.expiry.basis)}</small>${s.expiry.notes.map((x) => `<small>${esc(x)}</small>`).join("")}`)}
    ${row("Maintenance fees", `<span class="chip ${FEES[s.maintenance.state]}">${esc(s.maintenance.state === "none" ? "n/a" : s.maintenance.state)}</span> ${esc(s.maintenance.text)}`)}
    ${row("Terminal disclaimer", rec.terminal_disclaimer ? `Found in the USPTO events (${esc(rec.terminal_disclaimer.date || "")})` : "None found in the USPTO events; counsel should confirm")}
    ${row("US family", fam.length ? `<ul>${fam.map((f) => `<li>${f.side} (${esc(f.relation)}): ${esc(f.application)}${f.patent ? `, US ${esc(f.patent)}` : ""}${f.filed ? ` <small>filed ${esc(f.filed)}${f.status ? `; ${esc(f.status)}` : ""}</small>` : ""}</li>`).join("")}</ul>` : "No related US applications")}
    ${row("Elsewhere", `<a href="${s.espacenet}" target="_blank" rel="noopener">Espacenet family</a> for foreign coverage; check each market the company sells in. <a href="https://patentcenter.uspto.gov/applications/${encodeURIComponent(rec.application)}" target="_blank" rel="noopener">USPTO Patent Center</a>`)}
  </tbody></table></div><p class="sub" style="padding:0 12px">${esc(rec.source)}, retrieved ${esc(rec.retrieved || "")}.</p></article>`;
}

async function lookup(n) {
  const r = await fetch(`${CFG.worker}/patent/${encodeURIComponent(n)}`);
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error || `lookup failed (${r.status})`);
  return body;
}

$("#check").addEventListener("click", async () => {
  const list = splitNumbers($("#numbers").value);
  if (!list.length) { $("#status").textContent = "Enter at least one patent number."; return; }
  if (list.length > CFG.max) { $("#status").textContent = `Up to ${CFG.max} at a time.`; return; }
  $("#check").disabled = true;
  $("#results").innerHTML = "";
  for (const [i, n] of list.entries()) {
    $("#status").textContent = `Checking ${i + 1} of ${list.length}...`;
    try { $("#results").insertAdjacentHTML("beforeend", card(n, await lookup(n))); }
    catch (e) { $("#results").insertAdjacentHTML("beforeend", `<article class="pat"><h3>${esc(n)}</h3><p class="err">${esc(e.message)}</p></article>`); }
  }
  $("#status").textContent = `Done: ${list.length} checked.`;
  $("#check").disabled = false;
});
