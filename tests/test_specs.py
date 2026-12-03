"""Spec library (phase 7): every value is a sourced figure, a documented absence, or a stated search result."""

import re
from pathlib import Path

import pytest

from diligence.frameworks import load_specs

LIB = load_specs()
CATS = LIB["categories"]
TYPES = set(LIB["source_types"])
PRICE_TYPES = {"gsa", "paid", "s10", "list", "reported", "product_page", "datasheet"}
SPEC_TYPES = {"datasheet", "user_guide", "product_page", "paper", "service_guide", "reported"}
URL = re.compile(r"^https://\S+$")
# Terms the public content must never contain are kept in a local, git-excluded file (one per line);
# the check runs only where that file is present.
_TERMS = Path(__file__).with_name(".private-terms")
EXCLUDED = re.compile("|".join(_TERMS.read_text().split()), re.I) if _TERMS.exists() else None


def values():
    for c in CATS:
        for p in c["platforms"]:
            for k, v in p["values"].items():
                yield c, p, k, v


def test_categories_load_in_order():
    assert [c["key"] for c in CATS] == ["spatial", "dpcr", "immunoassay", "labelfree", "pat", "am"]
    for c in CATS:
        assert c["name"] and c["scope"] and c["fields"] and c["platforms"], c["key"]
        assert len({f["key"] for f in c["fields"]}) == len(c["fields"])
        assert all(f.get("label") and f.get("note") for f in c["fields"]), c["key"]


def test_every_platform_fills_every_field():
    for c in CATS:
        keys = [f["key"] for f in c["fields"]]
        for p in c["platforms"]:
            assert p["name"] and p["principle"], p
            assert sorted(p["values"]) == sorted(keys), f'{c["key"]}: {p["name"]}'


@pytest.mark.parametrize("c,p,k,v", list(values()), ids=lambda x: x if isinstance(x, str) else None)
def test_value_shape(c, p, k, v):
    where = f'{c["key"]} / {p["name"]} / {k}'
    states = [s for s in ("value", "not_stated", "not_found", "open") if s in v]
    assert len(states) == 1, where
    if "value" in v:
        assert str(v["value"]).strip(), where
        assert v["source"] in TYPES, where
        assert v["source"] in (PRICE_TYPES if k == "price" else SPEC_TYPES | {"gsa", "list"} if k == "cost_per_test" else SPEC_TYPES), where
        assert URL.match(v["url"]) and v.get("title"), where
        assert v.get("as_of"), where
        for m in v.get("more", []):
            assert URL.match(m["url"]) and m["source"] in TYPES, where
        if "usd" in v:
            assert isinstance(v["usd"], (int, float)) and v["usd"] > 0, where
    elif "not_stated" in v:
        assert v["not_stated"] is True and v["checked"] and all(URL.match(u) for u in v["checked"]), where
    else:
        assert str(v.get("not_found") or v.get("open")).strip(), where


def test_open_values_say_why():
    # open stays visible as "Not yet researched" (Josh 2026-12-03); the reason must say what is missing
    for c, p, k, v in values():
        if "open" in v:
            assert len(v["open"].strip()) > len("not researched"), f'{c["key"]} / {p["name"]} / {k}'


@pytest.mark.skipif(EXCLUDED is None, reason="no local private-terms file")
def test_no_private_terms():
    for c in CATS:
        assert not EXCLUDED.search(str(c)), c["key"]


def test_service_guides_only_in_am():
    for c, p, k, v in values():
        if v.get("source") == "service_guide":
            assert c["key"] == "am"


def test_price_bands_ascend_and_end_open():
    maxes = [b["max"] for b in LIB["price_bands"]]
    assert maxes[-1] is None and maxes[:-1] == sorted(maxes[:-1])


# Cross-links to the author's other trackers: public GitHub Pages sites only, never a private repo or tool.
PUBLIC = re.compile(r"^https://yottachem\.github\.io/(lifesci-tools-tracker|therapeutics-pipeline-tracker|am-process-atlas"
                    r"|funding-map|ai-materials-tracker)/\S*$")


def test_related_links_are_public_trackers():
    from diligence.frameworks import load_all
    links = [r for c in CATS for r in c.get("related", [])] + load_all()["related"]
    assert links
    for r in links:
        assert PUBLIC.match(r["url"]) and r["name"].strip() and r["text"].strip(), r


def test_am_rows_link_their_atlas_page():
    am = next(c for c in CATS if c["key"] == "am")
    for p in am["platforms"]:
        assert PUBLIC.match(p["link"]["url"]) and p["link"]["url"].endswith(".html"), p["name"]
