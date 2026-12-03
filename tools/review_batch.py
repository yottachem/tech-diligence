"""Render one dimension's phase 4 content batch as a markdown review doc for Josh.

The framework YAML stays the source of truth; this is a read-only view. Edits go back into the YAML.
Usage: uv run python tools/review_batch.py technology [-o path/to/review.md]
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

from diligence.frameworks import load_all

FAMILIES = [("instrument", "Instrument"), ("diagnostic", "Diagnostic or assay"), ("material", "Material or process")]


def cell(v) -> str:
    return " ".join(str(v).split()).replace("|", "\\|")


def table(head: list[str], rows: list[list]) -> list[str]:
    out = ["| " + " | ".join(head) + " |", "|" + "---|" * len(head)]
    out += ["| " + " | ".join(cell(c) for c in r) + " |" for r in rows]
    return out + [""]


def render(dim: str) -> str:
    data = load_all()
    fw, ladder = data["dimensions"][dim], data["ladder"]
    review = fw.get("review", {})
    out = [f"# Batch {review.get('batch', '?')}: {fw['name']} ({review.get('status', 'draft')})", "",
           f"Source of truth: `src/diligence/frameworks/` in `~/code/tech-diligence`. Regenerate with "
           f"`uv run python tools/review_batch.py {dim}`.", ""]
    if review.get("questions"):
        out += ["## Decisions needed", ""] + [f"{n}. {cell(q)}" for n, q in enumerate(review["questions"], 1)] + [""]
    rat = ladder.get("rationale", {}).get(dim, {})
    out += ["## Stage minimums", "", "Author's judgment, shown beside each minimum; the reader can change any minimum.", ""]
    words = {c["level"]: c["key"].capitalize() for c in fw.get("coverage", []) + fw.get("statuses", [])}
    shown = lambda m: "Not checked" if m is None else words.get(m, m)
    out += table(["Stage", "Minimum", "Rationale"],
                 [[s["name"], shown(s["minimums"][dim]), rat.get(k, "*not written*")]
                  for k, s in ladder["stages"].items()])
    if fw.get("caveats"):
        out += ["## Notes and assumptions shown to readers", "", "Shown beside the dimension on the page.", ""]
        out += [f"- {cell(c)}" for c in fw["caveats"]] + [""]
    note = {k: v for k, v in (ladder.get("stage_notes") or {}).items()}
    if note:
        out += ["Stage notes (all dimensions): " + "; ".join(f"{ladder['stages'][k]['name']}: {cell(v)}" for k, v in note.items()), ""]
    levels = fw.get("levels") or fw.get("anchors") or {}
    ex = fw.get("level_examples", {})
    if ex:
        out += ["## Levels and what they look like", ""]
        out += table(["Level", "Definition"] + [n for _, n in FAMILIES],
                     [[k, v] + [ex.get(k, {}).get(f, "") for f, _ in FAMILIES] for k, v in levels.items()])
    elif levels:
        out += ["## Anchors", ""] + table(["Level", "Anchor"], [[k, v] for k, v in levels.items()])
    if fw.get("coverage"):
        out += ["## Coverage levels", ""] + table(["Level", "Definition"], [[c["key"].capitalize(), c["definition"]] for c in fw["coverage"]])
    if fw.get("statuses"):
        out += ["## Status levels", ""] + table(["Level", "Status", "Definition"],
                                               [[x["level"], x["key"].replace("_", " ").capitalize(), x["definition"]] for x in fw["statuses"]])
    if fw.get("standards"):
        out += ["## Standards and when they apply", "", "*verify* = to check against the primary source before launch.", ""]
        out += table(["Standard", "Group", "Scope", "Applies when", "Note"],
                     [[x["name"], x["group"].replace("_", " "), x["scope"], x["applies_when"],
                       (x.get("note", "") + (" *verify*" if x.get("verify") else "")).strip()] for x in fw["standards"]])
    if fw.get("suggested_capabilities"):
        out += ["## Suggested capabilities", "", "Starting list; the reader adds, removes, and renames.", ""]
        out += [f"- {cell(c)}" for c in fw["suggested_capabilities"]] + [""]
    if fw.get("interview"):
        out += ["## Interview guide", ""] + table(["#", "Question", "Strong answer", "Red-flag answer"],
                                                  [[n, q["q"], q["strong"], q["red_flag"]] for n, q in enumerate(fw["interview"], 1)])
    if fw.get("red_flags"):
        out += ["## Red-flag patterns", "", "Public cases are added later, from tier-1 sources only.", ""]
        out += table(["#", "Pattern", "Why it matters"], [[n, r["pattern"], r["why"]] for n, r in enumerate(fw["red_flags"], 1)])
    return "\n".join(out)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("dimension")
    ap.add_argument("-o", "--out", type=Path)
    a = ap.parse_args()
    text = render(a.dimension)
    if a.out:
        a.out.parent.mkdir(parents=True, exist_ok=True)
        a.out.write_text(text + "\n")
        print(a.out)
    else:
        sys.stdout.write(text + "\n")
