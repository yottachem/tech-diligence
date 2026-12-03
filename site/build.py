"""Build the site into site/dist from the framework files.

Pages: index (the scorer), requests (data-room request list), interview (interview guide), red-flags, reference,
methods. The scorer and the request list run in the browser (site/static/*.js); the build embeds the framework data
as JSON so pages need no fetch. Nothing the reader enters leaves the tab. The other pages are static.

Usage: uv run python site/build.py [--preview]
--preview marks the page as an internal preview (noindex, banner, draft callout) and adds the fictional preview
sample (site/preview-sample.yaml), a test fixture only. The sample is never in a public build; readers get the
worked examples (src/diligence/examples/, all fictional).
"""
from __future__ import annotations

import datetime as dt
import json
import os
import shutil
import sys
from pathlib import Path

import yaml
from jinja2 import Environment, FileSystemLoader, select_autoescape
from markupsafe import Markup

from diligence.frameworks import load_all

HERE = Path(__file__).resolve().parent
DIST = HERE / "dist"
NAV = [("index", "Scorer"), ("requests", "Request list"), ("interview", "Interview guide"), ("red-flags", "Red flags"),
       ("ip", "IP check"), ("specs", "Spec library"), ("reference", "Reference"), ("methods", "Methods")]
DISPLAY_ORDER = ["technology", "manufacturing", "ip", "team", "customer", "software", "regulatory"]
SCRIPTED = {"index", "requests"}
IP_WORKER = "https://tech-diligence-ip.joshuaritchey.workers.dev"
# Same labels as GROUP in scorer.js
GROUPS = {"product_safety": "Product safety", "emc": "Electromagnetic compatibility", "materials": "Materials and environment",
          "medical": "Medical and diagnostics"}
FAMILIES = [("instrument", "Instrument"), ("diagnostic", "Diagnostic or assay"), ("material", "Material or process")]  # pages that embed the framework data for their script


def site_data(preview: bool) -> dict:
    data = load_all()
    if preview:
        data["sample"] = yaml.safe_load((HERE / "preview-sample.yaml").read_text())
    return data


def level_text(data: dict) -> callable:
    """Same wording as labels().levelText in memo.js."""
    reg = {s["level"]: s["key"].replace("_", " ").capitalize() for s in data["dimensions"]["regulatory"]["statuses"]}
    team = {1: "Gap", 2: "Thin", 3: "Covered"}

    def text(d: str, level) -> str:
        if level is None:
            return "none"
        if d == "technology":
            return f"TRL {level}"
        if d == "manufacturing":
            return f"MRL {level}"
        if d == "team":
            return team[level]
        if d == "regulatory":
            return reg[level]
        return f"{level} of 5"
    return text


def price_band(data: dict) -> callable:
    """The library's price band for a stated USD amount; empty when the source gives no number."""
    bands = data["specs"]["price_bands"]

    def band(usd) -> str:
        if not isinstance(usd, (int, float)):
            return ""
        return next(b["label"] for b in bands if b["max"] is None or usd < b["max"])
    return band


def main(preview: bool = False, dist: Path = DIST, today: dt.date | None = None) -> Path:
    today = today or dt.date.today()
    data = site_data(preview)
    env = Environment(loader=FileSystemLoader(HERE / "templates"), autoescape=select_autoescape(["html", "j2"]),
                      trim_blocks=True, lstrip_blocks=True)
    ctx = {"preview": preview, "built": today.isoformat(), "nav": NAV, "sample": "sample" in data, "fw": data,
           "order": DISPLAY_ORDER, "level_text": level_text(data),
           "groups": GROUPS, "families": FAMILIES,
           # The IP Worker (worker/, deployed 2026-12-03); TD_IP_WORKER overrides, e.g. http://localhost:8787 for
           # `wrangler dev`. The Worker answers only origins in its ALLOWED_ORIGINS; empty disables the check.
           "price_band": price_band(data),
           "ip_worker": os.environ.get("TD_IP_WORKER", IP_WORKER).rstrip("/"), "ip_max": 25}
    if dist.exists():
        shutil.rmtree(dist)
    dist.mkdir(parents=True)
    def embed(d: dict) -> Markup:
        return Markup(json.dumps(d, separators=(",", ":"), ensure_ascii=False).replace("</", "<\\/"))
    # the request list does not use the spec library, so it is left out of that page
    embeds = {"index": embed(data), "requests": embed({k: v for k, v in data.items() if k not in ("specs", "examples", "related", "funding", "sample")})}
    for page, _ in NAV:
        extra = {"data_json": embeds[page]} if page in SCRIPTED else {}
        (dist / f"{page}.html").write_text(env.get_template(f"{page}.html.j2").render(**ctx, page=page, **extra))
    for f in (HERE / "static").iterdir():
        if f.is_file():
            shutil.copy(f, dist / f.name)
    (dist / ".nojekyll").touch()
    print(f"{dist}: {sum(1 for p in dist.rglob('*') if p.is_file())} files{' (preview)' if preview else ''}")
    return dist


if __name__ == "__main__":
    main(preview="--preview" in sys.argv[1:])
