"""Write src/diligence/frameworks/specs/am.yaml from the AM Process Atlas (~/code/am-process-atlas).

Rerun after the atlas changes:  uv run python tools/import_am_atlas.py [path/to/am-process-atlas]

The atlas gives bands, not point values, each backed by refs. Here each band becomes one value: the band label,
the refs' notes, and the refs as sources, typed by publisher (the vendor's own site, a paper, a service bureau's
design guide, or reported). A band the atlas marks as an estimate has no published figure, so it reads not found.
"""

import datetime as dt
import sys
from pathlib import Path

import yaml

SITE = "https://yottachem.github.io/am-process-atlas/"  # the atlas's public site
ATLAS = Path(sys.argv[1] if len(sys.argv) > 1 else Path.home() / "code/am-process-atlas")
OUT = Path(__file__).resolve().parents[1] / "src/diligence/frameworks/specs/am.yaml"

FIELDS = [("min_feature", "Smallest typical feature"), ("max_part", "Largest part, one dimension"),
          ("price", "Entry system price")]
ATLAS_FIELD = {"min_feature": "min_feature", "max_part": "max_part", "price": "system_price"}
PAPERS = {"Materials (via PMC)", "NASA (Gradl, Ely)"}
SERVICE = {"Protolabs", "Xometry", "Hubs", "Stratasys Direct", "Röchling (service provider)"}
COMPANY_SITES = {"Xerox"}   # makers not in vendors.yaml
# aniwaa.com outage (OVHcloud "Website unavailable", 2026-12-03): Wayback copies used where the copy shows every
# figure the ref cites (checked 2026-12-03, Josh approved). Remove an entry once the live page is back and rechecked.
ARCHIVED = {
    "https://www.aniwaa.com/product/3d-printers/trumpf-truprint-1000-lmf/": "20230927093548",
    "https://www.aniwaa.com/product/3d-printers/markforged-mark-two/": "20261015080228",
    "https://www.aniwaa.com/product/3d-printers/cead-bead/": "20231208102219",
    "https://www.aniwaa.com/product/3d-printers/xjet-carmel-1400c/": "20250223201111",
}


def cite(r: dict) -> tuple[str, str]:
    """Title and URL for a ref, swapping in the archived copy where the live page is down."""
    title = f'{r["title"]} ({r["publisher"]})'
    ts = ARCHIVED.get(r["url"])
    if not ts:
        return title, r["url"]
    return f'{title[:-1]}, archived {ts[:4]}-{ts[4:6]})', f'https://web.archive.org/web/{ts}/{r["url"]}'


RANK = {"product_page": 0, "paper": 1, "service_guide": 2, "reported": 3}


def source_type(publisher: str, vendors: set) -> str:
    if publisher in vendors or publisher in COMPANY_SITES:
        return "product_page"
    if publisher in PAPERS or publisher.startswith("Springer"):
        return "paper"
    if publisher in SERVICE:
        return "service_guide"
    return "reported"


def main() -> None:
    ref = ATLAS / "reference"
    processes = yaml.safe_load((ref / "processes.yaml").read_text())["processes"]
    bands = yaml.safe_load((ref / "bands.yaml").read_text())
    vendors = {v["name"] for v in yaml.safe_load((ref / "vendors.yaml").read_text())["vendors"]}
    families = {f["id"]: f["name"] for f in yaml.safe_load((ref / "families.yaml").read_text())["families"]}
    label = {f: {b["id"]: b["label"].replace("–", " to ") for b in bands[f]["bands"]} for f in ATLAS_FIELD.values()}
    month = dt.date.today().strftime("%Y-%m")

    platforms = []
    for p in processes:
        values = {}
        for key, _ in FIELDS:
            f = ATLAS_FIELD[key]
            band = p["bands"][f]
            refs = sorted((r for r in p.get("refs") or [] if f in r.get("supports", [])),
                          key=lambda r: RANK[source_type(r["publisher"], vendors)])
            if f in (p.get("estimated") or []) or not refs:
                values[key] = {"not_found": "No published figure: the AM Process Atlas marks this band an estimate"}
                continue
            first, rest = refs[0], refs[1:]
            v = {"value": label[f][band], "source": source_type(first["publisher"], vendors),
                 "title": cite(first)[0], "url": cite(first)[1], "as_of": month}
            notes = [r["note"] for r in refs if r.get("note")]
            extra = (p.get("band_notes") or {}).get(f)
            if notes or extra:
                v["note"] = "; ".join(notes + ([extra] if extra else []))
            if rest:
                v["more"] = [{"title": cite(r)[0], "url": cite(r)[1],
                              "source": source_type(r["publisher"], vendors)} for r in rest]
            values[key] = v
        platforms.append({"name": p["name"], "vendor": "", "principle": families.get(p["family"], p["family"])
                          + (f' ({p["aka"]})' if p.get("aka") else ""),
                          "link": {"text": "Atlas page", "url": f'{SITE}{p["id"]}.html'}, "values": values})

    doc = {
        "key": "am", "name": "Additive manufacturing processes", "status": "approved",
        "imported": f"AM Process Atlas, reference/processes.yaml, {dt.date.today().isoformat()} (tools/import_am_atlas.py)",
        "scope": "Additive processes, one row per process rather than per product. Bands, not point values: entry "
                 "prices, feature sizes, and part sizes vary by vendor, configuration, and geometry, so each value is "
                 "the band the process typically falls in.",
        "fields": [{"key": "min_feature", "label": "Smallest typical feature", "note": bands["min_feature"]["note"]},
                   {"key": "max_part", "label": "Largest part, one dimension", "note": bands["max_part"]["note"]},
                   {"key": "price", "label": "Entry system price", "note": bands["system_price"]["note"]}],
        "caveats": [
            "A band says where a process typically falls, not what a given machine does; compare a company's claim with the band and the note's figures together.",
            "Most entry prices rest on trade press, aggregators, or resellers (the Reported chip), because vendors rarely publish prices.",
        ],
        "related": [{"name": "AM Process Atlas", "url": SITE,
                     "text": "Where each process fits, with its rating, vendors, materials, and a buy-versus-outsource "
                             "calculator. Each row below links its atlas page."}],
        "platforms": platforms,
    }
    head = "# Generated by tools/import_am_atlas.py from the AM Process Atlas. Edit the atlas, then rerun; do not edit here.\n"
    OUT.write_text(head + yaml.safe_dump(doc, sort_keys=False, allow_unicode=True, width=120))
    print(f"wrote {OUT.relative_to(OUT.parents[4])}: {len(platforms)} processes")


if __name__ == "__main__":
    main()
