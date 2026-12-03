"""Check every cited URL (framework references, spec-library sources, examples, related trackers, templates)
and write data/linkcheck.json.

Sites that refuse automated requests (401, 403, 429, 999) are reported as blocked, not failed; check those by hand
and list the ones confirmed in a browser under `manual_ok` in data/linkcheck-manual.yaml.
Usage: uv run python tools/linkcheck.py            # run the check, write data/linkcheck.json
       uv run python tools/linkcheck.py --list     # print the URL set only
       uv run python tools/linkcheck.py --report   # failures from the last run not covered by an allowance, as an issue body
"""
import json
import re
import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "src"))
from diligence.frameworks import load_all  # noqa: E402

OUT = ROOT / "data" / "linkcheck.json"
UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36"
BLOCKED = {401, 403, 429, 454, 999}
RATE_LIMITED_503 = ("https://web.archive.org/",)  # archive.org answers 503 when throttling; a dead snapshot is 404
URL = re.compile(r"https?://[^\s\"'<>)\]]+")
SKIP = re.compile(r"^https?://(localhost|127\.0\.0\.1)|\{\{|\$\{|^https://fonts\.(googleapis|gstatic)\.com/?$")  # local dev, placeholders, preconnect origins


def _walk(node, path, out):
    if isinstance(node, dict):
        for k, v in node.items():
            _walk(v, f"{path}.{k}" if path else str(k), out)
    elif isinstance(node, list):
        for i, v in enumerate(node):
            _walk(v, f"{path}[{i}]", out)
    elif isinstance(node, str):
        for u in URL.findall(node):
            u = u.rstrip(".,;:")
            if not SKIP.search(u):
                out.setdefault(u, set()).add(path if path.startswith("site/") else re.sub(r"\[\d+\]", "", ".".join(path.split(".")[:2])))


def urls() -> dict:
    out: dict = {}
    _walk(load_all(), "", out)
    for f in sorted((ROOT / "site" / "templates").glob("*")) + sorted((ROOT / "site" / "static").glob("*.js")):
        _walk(f.read_text(), f"site/{f.parent.name}/{f.name}", out)
    return out


def check(url):
    try:
        r = requests.get(url, headers={"User-Agent": UA, "Accept": "*/*"}, timeout=(15, 60), allow_redirects=True, stream=True)
        r.close()
        return r.status_code
    except requests.RequestException as e:
        return type(e).__name__


def run():
    used = urls()
    with ThreadPoolExecutor(8) as ex:
        status = dict(zip(used, ex.map(check, used)))
    rows = [{"url": u, "status": s, "used_by": sorted(used[u])} for u, s in sorted(status.items())]
    ok = [r for r in rows if isinstance(r["status"], int) and r["status"] < 400]
    blocked = [r for r in rows if r["status"] in BLOCKED or (r["status"] == 503 and r["url"].startswith(RATE_LIMITED_503))]
    failed = [r for r in rows if r not in ok and r not in blocked]
    result = {"checked": date.today().isoformat(), "n_urls": len(rows), "n_ok": len(ok), "n_blocked": len(blocked),
              "n_failed": len(failed), "urls": sorted(used), "failed": failed, "blocked": blocked}
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text(json.dumps(result, indent=1) + "\n")
    return result


if __name__ == "__main__":
    if "--report" in sys.argv:
        import yaml
        allow_file = ROOT / "data" / "linkcheck-allow.yaml"
        today = date.today()
        allowed = {a["url"] for a in yaml.safe_load(allow_file.read_text())["allow"] if a["until"] >= today} if allow_file.exists() else set()
        for r in json.loads(OUT.read_text())["failed"]:
            if r["url"] not in allowed:
                print(f"- {r['url']} ({r['status']}): {', '.join(r['used_by'])}")
    elif "--list" in sys.argv:
        for u, by in sorted(urls().items()):
            print(u, sorted(by))
    else:
        res = run()
        print(f"{res['n_ok']} ok, {res['n_blocked']} blocked, {res['n_failed']} failed")
        for r in res["failed"] + res["blocked"]:
            print(f"  {r['status']!s:24} {r['url']}  <- {', '.join(r['used_by'][:3])}")
