"""Copy the narrative files out of a Pentiment install, verifying every copy by SHA-256.

The install is only ever read. The files are plain JSON text inside the install folder; nothing
is decrypted, unpacked or patched.
"""

from __future__ import annotations

import csv
import hashlib
import shutil
from pathlib import Path

from .workspace import ws

BASE = "Pentiment_Data/StreamingAssets"
SOURCES = (
    ("Conversations", f"{BASE}/design/conversations", "*.conversationasset"),
    ("GlobalVariables", f"{BASE}/design/globalvariables", "*.globalvariablesbundle"),
    ("Quests", f"{BASE}/design/quests", "*.questbundle"),
    ("GameData", f"{BASE}/design/gamedata", "bundle.gamedatabundle"),
    ("StringTables", f"{BASE}/localized", "text_*.stringtablebundle"),
)
FIELDS = ["path", "bytes", "sha256"]


def sha256(path: Path) -> str:
    with path.open("rb") as handle:
        return hashlib.file_digest(handle, "sha256").hexdigest()


def main(game_dir: Path) -> list[dict]:
    game_dir = Path(game_dir).resolve()
    if not (game_dir / BASE).is_dir():
        raise SystemExit(f"Not a Pentiment install (no {BASE} folder): {game_dir}")
    if ws.ROOT == game_dir or game_dir in ws.ROOT.parents:
        raise SystemExit("The output folder must not be inside the game install.")
    if any(ws.ASSETS.iterdir()):
        raise SystemExit(f"{ws.ASSETS} is not empty. Choose a new --out folder, or delete the old one yourself.")
    rows = []
    for category, folder, pattern in SOURCES:
        found = sorted((game_dir / folder).rglob(pattern))
        if not found:
            raise SystemExit(f"No {pattern} found in {folder}")
        for source in found:
            relative = source.relative_to(game_dir)
            target = ws.ASSETS / category / relative
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(source, target)
            digest = sha256(source)
            if sha256(target) != digest:
                raise SystemExit(f"Copy does not match its source: {relative}")
            rows.append({"path": relative.as_posix(), "bytes": source.stat().st_size, "sha256": digest})
    rows.sort(key=lambda row: row["path"].lower())
    with (ws.DOCS / "manifest.csv").open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, FIELDS, lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)
    return rows
