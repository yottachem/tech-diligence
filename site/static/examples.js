// Worked examples (src/diligence/examples/, all fictional) and the Funding Map handoff.
// No DOM here, so node tests can run it (tests/js/examples.test.mjs).
import { emptyState } from "./model.js";
import { pickBench } from "./specs.js";

export const exampleOf = (state, data) => (data.examples || []).find((e) => e.id === state.example) || null;

// An example's scorer state. Spec rows name their benchmark as "category|platform name|field"; the pick copies the
// library's current value and source, the same as a reader's pick would.
export function exampleState(ex, data) {
  const s = { ...emptyState(data.ladder), ...structuredClone(ex.state), example: ex.id };
  s.specs = (s.specs || []).map(({ bench, ...row }) => {
    if (!bench) return { bench_value: "", bench_source: "", bench_url: "", ...row };
    const [ck, pname, fk] = bench.split("|");
    const c = (data.specs?.categories || []).find((x) => x.key === ck);
    const i = c ? c.platforms.findIndex((p) => p.name === pname) : -1;
    return pickBench({ bench_value: "", bench_source: "", bench_url: "", ...row }, data.specs, `${ck}|${i}|${fk}`);
  });
  return s;
}

// The Funding Map roadmap with this company's technology readiness (its weakest element), domains, and state.
// Nothing else goes in the link: no company name and no other score. Null for lenses without the handoff.
export function fundingUrl(state, data, trl) {
  const f = data.funding;
  if (!f || !f.lenses.includes(state.lens)) return null;
  const q = new URLSearchParams({ e: "small-business" });
  if (Number.isInteger(trl)) q.set("t", String(trl));
  for (const d of state.funding?.domains || []) if (d in f.domains) q.append("d", d);
  if (state.funding?.state in f.states) q.set("s", state.funding.state);
  return `${f.url}?${q}`;
}
