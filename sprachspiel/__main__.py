"""Command line: python -m sprachspiel {build,verify,demo,leakcheck}."""

from __future__ import annotations

import argparse
import json
import shutil
import sys
import tempfile
from pathlib import Path

from . import demo, leakcheck, verify
from .pentiment import build, enrich, review, stage, validate
from .pentiment.workspace import ws

REPO = Path(__file__).resolve().parent.parent
PENTIMENT = {
    "name": "Pentiment",
    "description": "Offline, read-only corpus built from a local copy of the game. Nothing is fetched or written back.",
    "notice": "Game text is copyrighted: do not publish this site or its data folder.",
}


def run(game_dir: Path, out: Path, corpus: dict, reviewed: Path | None = None) -> dict:
    """stage -> validate -> review -> enrich -> validate (gate) -> build."""
    ws.use(out)
    print(f"Staging files from {game_dir}")
    stage.main(game_dir)
    print("Validating and classifying references")
    validate.main()
    review.main()
    enrich.main()
    gate = validate.main()
    if not gate["ready_for_normalization"]:
        raise SystemExit(f"Stopped: unexplained references or parse errors. See {ws.DOCS / 'corpus_validation_report.md'}")
    if reviewed:
        new = verify.unreviewed(ws.DOCS / "reference_dispositions.csv", reviewed)
        if new:
            print(f"WARNING: {len(new)} references were classified by rule only; nobody has reviewed them:")
            for kind, name, identifier, status in new:
                print(f"  - {name}: {kind} {identifier} -> {status}")
    print("Building the viewer")
    shutil.copytree(REPO / "viewer", ws.SITE, dirs_exist_ok=True)
    summary = build.main(corpus)
    (ws.DOCS / "summary.json").write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8", newline="\n")
    print(json.dumps(summary, indent=2))
    print(f"Open {ws.SITE / 'index.html'}")
    return summary


def main() -> int:
    parser = argparse.ArgumentParser(prog="sprachspiel")
    commands = parser.add_subparsers(dest="command", required=True)
    cmd = commands.add_parser("build", help="build the Pentiment corpus from your own copy of the game")
    cmd.add_argument("--game-dir", type=Path, required=True, help="install folder, the one holding Pentiment_Data")
    cmd.add_argument("--out", type=Path, default=Path("build/pentiment"))
    cmd = commands.add_parser("verify", help="compare a finished build with the published reference")
    cmd.add_argument("--out", type=Path, default=Path("build/pentiment"))
    cmd = commands.add_parser("demo", help="build a small invented corpus; needs no game")
    cmd.add_argument("--out", type=Path, default=Path("build/demo"))
    cmd = commands.add_parser("leakcheck", help="maintainers: look for game text in this repository and its history")
    cmd.add_argument("--assets", type=Path, default=Path("build/pentiment/assets"), help="staged game files")
    cmd.add_argument("--repo", type=Path, default=REPO)
    args = parser.parse_args()

    if args.command == "build":
        run(args.game_dir, args.out, PENTIMENT, verify.REFERENCE / "dispositions.csv")
        return 0
    if args.command == "verify":
        return verify.main(args.out)
    if args.command == "demo":
        with tempfile.TemporaryDirectory() as folder:
            demo.write_game(Path(folder))
            run(Path(folder), args.out, demo.CORPUS)
        return 0
    return leakcheck.main(args.assets, args.repo)


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.exit(main())
