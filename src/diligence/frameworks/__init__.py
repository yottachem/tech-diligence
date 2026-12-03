"""Framework files: scales, rubrics, the stage ladder, and lens wording."""

from pathlib import Path

import yaml

HERE = Path(__file__).parent

# Dimension key -> framework file, in display order.
DIMENSION_FILES = {
    "technology": "trl.yaml",
    "manufacturing": "mrl.yaml",
    "ip": "rubrics/ip.yaml",
    "team": "team.yaml",
    "customer": "rubrics/customer.yaml",
    "regulatory": "compliance.yaml",
    "software": "rubrics/software.yaml",
}


def load(name: str) -> dict:
    return yaml.safe_load((HERE / name).read_text())


def load_all() -> dict:
    """Everything the site build and the browser need, keyed by role."""
    return {
        "dimensions": {k: load(f) for k, f in DIMENSION_FILES.items()},
        "evidence": load("evidence.yaml"),
        "ladder": load("stage-ladder.yaml"),
        "risk": load("risk.yaml"),
        "requests": load("requests.yaml"),
        "specs": load_specs(),
        "related": load("related.yaml")["trackers"],
        "funding": load("funding.yaml"),
        "examples": load_examples(),
    }


def load_specs() -> dict:
    """The spec library: specs/library.yaml plus one file per category, in its order."""
    lib = load("specs/library.yaml")
    lib["categories"] = [load(f"specs/{k}.yaml") for k in lib["categories"]]
    return lib


EXAMPLES = ["quillfield", "fennwick", "veridane"]  # worked examples (all fictional), in display order


def load_examples() -> list:
    """The worked examples: src/diligence/examples/<id>.yaml."""
    return [yaml.safe_load((HERE.parent / "examples" / f"{k}.yaml").read_text()) for k in EXAMPLES]
