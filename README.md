# Technical Due Diligence Scorecard

Weakest-link technical diligence for early hardware, instrument, diagnostics, and materials companies. The reader enters evidence in the browser; the tool scores seven dimensions, gives a stage verdict, builds a risk register, and produces a one-page memo. Deal data stays in the browser.

Site: https://yottachem.github.io/tech-diligence/

Rubric anchors, stage minimums, risk anchors, and the spec library are reviewed; every figure cites its source. The worked examples are fictional. A planning aid, not legal, investment, or regulatory advice. MIT licensed.

## Layout

| Path | What |
|---|---|
| `src/diligence/rules.py` | Scoring rules (weakest link, stage verdict, gaps, risk tiers) |
| `site/static/rules.js` | The same rules for the browser |
| `tests/fixtures/rules.json` | Shared cases both must pass (built by `build_rules_fixtures.py`, hand-written expects) |
| `src/diligence/frameworks/` | TRL, MRL, evidence grades, team coverage, compliance applicability, 1-5 rubrics, stage ladder, risk P x I |
| `site/build.py` | Builds `site/dist` (Jinja), embedding the framework data as JSON |
| `site/static/scorer.js`, `model.js` | The scorer page and its state-to-rules mapping |
| `src/diligence/frameworks/specs/` | Spec library: headline specs per category, each value sourced or marked not stated / not found |
| `src/diligence/examples/` | Worked examples (fictional companies) |
| `worker/` | Cloudflare Worker for the IP quick check (USPTO Open Data Portal lookup; the API key is a Worker secret) |
| `tools/` | Link check, AM Process Atlas import, review-doc renderer |
| `data/` | Last link check and its dated allowances |

## Test

```
uv run pytest
node --test "tests/js/*.test.mjs"
```

Launch gate (phase 9): `uv run python tools/linkcheck.py` writes `data/linkcheck.json`; then `LAUNCH_GATE=1 uv run pytest tests/test_launch_gate.py` fails on draft frameworks, open `verify` flags, a stale or incomplete linkcheck, or failed links. Blocked hosts (401/403/429) are listed for a hand check; failures in `data/linkcheck-allow.yaml` pass until their `until` date.

`tests/fixtures/site-data.json` is the preview build's data for the JS model tests; `test_site.py` fails when it is stale. Rebuild it after any framework change:

```
uv run python -c "import json,sys; sys.path.insert(0,'site'); import build; open('tests/fixtures/site-data.json','w').write(json.dumps(build.site_data(True), indent=1, ensure_ascii=False)+'\n')"
```

## Preview

```
uv run python site/build.py --preview
cd site/dist && python3 -m http.server 8799 --bind 127.0.0.1
```

Open http://127.0.0.1:8799/index.html#sample for the fictional preview sample. `--preview` adds the sample, a noindex tag, and a draft banner; a build without it has none of them.
