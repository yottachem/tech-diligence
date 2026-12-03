// Spec audit (trl.yaml spec_audit) and its benchmarks from the spec library (frameworks/specs/).
// No DOM here, so node tests can run it (tests/js/specs.test.mjs). A picked benchmark is copied into the row,
// value and source both, so a saved assessment and its memo do not change when the library does.

export const SPEC_FIELDS = ["spec", "claimed", "demonstrated", "bench_value", "bench_source", "bench_url"];

export const newSpec = (id) => ({ id, spec: "", claimed: "", demonstrated: "", evidence: "claimed", bench_value: "", bench_source: "", bench_url: "" });

const category = (lib, key) => (lib?.categories || []).find((c) => c.key === key);

// Picker options for one category: one group per field, one option per platform that states a value.
// ref = "category|platform index|field"
export function benchOptions(lib, catKey) {
  const c = category(lib, catKey);
  if (!c) return [];
  return c.fields.map((f) => ({
    field: f.key, label: f.label,
    items: c.platforms.map((p, i) => [p, i]).filter(([p]) => p.values[f.key]?.value != null)
      .map(([p, i]) => ({ ref: `${c.key}|${i}|${f.key}`, text: `${p.name}: ${p.values[f.key].value}` })),
  })).filter((g) => g.items.length);
}

// What a pick copies into the row; null when the ref no longer resolves.
export function benchFor(lib, ref) {
  const [ck, pi, fk] = String(ref || "").split("|");
  const c = category(lib, ck), p = c?.platforms[Number(pi)], v = p?.values[fk], f = c?.fields.find((x) => x.key === fk);
  if (!v || v.value == null || !f) return null;
  const type = lib.source_types[v.source]?.name || v.source;
  return {
    label: f.label,
    bench_value: `${p.name}${p.vendor ? ` (${p.vendor})` : ""}: ${v.value}`,
    bench_source: `${type}: ${v.title}${v.as_of ? `, ${v.as_of}` : ""}`,
    bench_url: v.url,
  };
}

// Apply a pick to a row: the benchmark always; the spec name only when the reader has not typed one.
export function pickBench(row, lib, ref) {
  const b = benchFor(lib, ref);
  if (!b) return row;
  return { ...row, spec: row.spec.trim() ? row.spec : b.label, bench_value: b.bench_value, bench_source: b.bench_source, bench_url: b.bench_url };
}

// Memo rows: only specs with something entered, evidence named.
export function specRows(state, grades) {
  const name = Object.fromEntries(grades.map((g) => [g.key, g.name]));
  return (state.specs || []).filter((s) => [s.spec, s.claimed, s.demonstrated].some((x) => x.trim()))
    .map((s) => ({ spec: s.spec.trim() || "Unnamed spec", claimed: s.claimed, demonstrated: s.demonstrated,
      evidence: name[s.evidence] || "", benchmark: s.bench_value, source: s.bench_source, url: s.bench_url }));
}
