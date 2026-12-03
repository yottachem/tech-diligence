// US patent numbers as people type them: "US 12,140,520 B2", "12140520", "RE49,123", "D912,345", "PP34,567".
// Returns the ODP form (digits, with RE/D/PP prefix kept) or null.
export function parsePatentNumber(raw) {
  const s = String(raw ?? "").toUpperCase().replace(/[\s,.\-]/g, "").replace(/^US/, "");
  const m = s.match(/^(RE|D|PP)?0*(\d{4,8})(?:[A-Z]\d?)?$/);
  if (!m) return null;
  return `${m[1] || ""}${m[2]}`;
}
