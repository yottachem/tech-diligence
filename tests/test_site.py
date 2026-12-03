"""The site builds, embeds the framework data, and keeps the preview sample (a test fixture) out of public builds."""

import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).parents[1]
sys.path.insert(0, str(ROOT / "site"))
import build  # noqa: E402

from diligence import rules  # noqa: E402

FIXTURE = ROOT / "tests" / "fixtures" / "site-data.json"


def embedded(html: str) -> dict:
    m = re.search(r'<script type="application/json" id="dd-data">(.*?)</script>', html, re.S)
    return json.loads(m.group(1))


@pytest.mark.parametrize("preview", [False, True])
def test_build(tmp_path, preview):
    dist = build.main(preview=preview, dist=tmp_path / "dist")
    html = (dist / "index.html").read_text()
    data = embedded(html)
    assert list(data["dimensions"]) == rules.DIMENSIONS
    assert ("sample" in data) is preview
    assert ("Internal preview" in html) is preview
    assert ('name="robots" content="noindex"' in html) is preview
    for f in ("rules.js", "model.js", "memo.js", "scorer.js", "requests.js", "requests-page.js", "ip.js", "ip-page.js"):
        assert (dist / f).exists()
    for page, _ in build.NAV:
        html = (dist / f"{page}.html").read_text()
        assert ("Internal preview" in html) is preview, page
        assert "—" not in html, page
        assert ('id="dd-data"' in html) is (page in build.SCRIPTED), page
    # the static pages carry the framework content
    fw = build.site_data(False)
    assert fw["dimensions"]["ip"]["interview"][0]["q"].split(" ")[0] in (dist / "interview.html").read_text()
    assert "Rubric and guide by Joshua Ritchey" in (dist / "methods.html").read_text()
    for d in rules.DIMENSIONS:
        assert f'id="{d}"' in (dist / "reference.html").read_text()
        assert f'id="{d}"' in (dist / "red-flags.html").read_text()


def test_model_fixture_is_current():
    """tests/js/model.test.mjs reads the preview build's data; rebuild the fixture when frameworks change."""
    assert json.loads(FIXTURE.read_text()) == json.loads(json.dumps(build.site_data(preview=True)))


@pytest.mark.skipif(shutil.which("node") is None, reason="node not installed")
def test_js_suites_pass():
    r = subprocess.run(["node", "--test", "tests/js/rules.test.mjs", "tests/js/model.test.mjs", "tests/js/memo.test.mjs", "tests/js/requests.test.mjs", "tests/js/ip.test.mjs", "worker/test/worker.test.mjs"], cwd=ROOT, capture_output=True, text=True)
    assert r.returncode == 0, r.stdout[-2000:]
