"""Compare a finished build with the reference published in reference/pentiment/."""

from __future__ import annotations

import csv
import hashlib
import json
from pathlib import Path

REFERENCE = Path(__file__).resolve().parent.parent / "reference/pentiment"


def rows(path: Path) -> dict[str, tuple]:
    with path.open(encoding="utf-8", newline="") as handle:
        return {row["path"].lower(): (row["bytes"], row["sha256"]) for row in csv.DictReader(handle)}


def data_hashes(out: Path) -> dict[str, str]:
    return {path.name: hashlib.sha256(path.read_bytes()).hexdigest() for path in sorted((out / "site/data").glob("*.js"))}


def unreviewed(found: Path, reviewed: Path) -> list[tuple]:
    """Dispositions in a build that are not in the published, hand-checked table."""
    def entries(path: Path) -> set[tuple]:
        with path.open(encoding="utf-8", newline="") as handle:
            return {(r["kind"], r["source"].rsplit("/", 1)[-1].lower(), r["identifier"], r["status"]) for r in csv.DictReader(handle)}
    return sorted(entries(found) - entries(reviewed))


def differences(expected: dict, actual: dict) -> list[str]:
    return sorted(key for key in expected.keys() | actual.keys() if expected.get(key) != actual.get(key))


def main(out: Path, reference: Path = REFERENCE) -> int:
    expected = json.loads((reference / "expected.json").read_text(encoding="utf-8"))
    checks = {
        "game files": differences(rows(reference / "manifest.csv"), rows(out / "reports/manifest.csv")),
        "corpus totals": differences(expected["summary"], json.loads((out / "reports/summary.json").read_text(encoding="utf-8"))),
        "generated data": differences(expected["data_sha256"], data_hashes(out)),
    }
    for name, changed in checks.items():
        print(f"{'DIFFERENT' if changed else 'identical':10} {name}")
        for item in changed[:20]:
            print(f"           - {item}")
        if len(changed) > 20:
            print(f"           ... and {len(changed) - 20} more")
    if checks["game files"]:
        print(f"Your game files are not the ones the reference was made from (Steam build {expected['steam_build_id']}).")
        print("A game update explains differences in the other two checks. Report your build ID with your results.")
    return 1 if any(checks.values()) else 0
