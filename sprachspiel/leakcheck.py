"""Look for game text in the repository: files that git would publish, and every past version.

Compares against every string in every language of the staged string tables. A hit is any run of
25 characters shared with a game string (10 for Chinese, Japanese and Korean). Shorter quotations
are not detected, so a clean result does not replace reading the diff.
"""

from __future__ import annotations

import json
import re
import subprocess
from pathlib import Path

RUN, RUN_CJK = 25, 10
CJK = ("jajp", "kokr", "zhch")


def normalize(text: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"<[^<>]*>", "", text)).strip().lower()


def windows(text: str, size: int) -> set[str]:
    return {text[i:i + size] for i in range(len(text) - size + 1)}


def published(repo: Path) -> dict[str, str]:
    def git(*args: str) -> bytes:
        return subprocess.run(["git", "-C", str(repo), *args], check=True, capture_output=True).stdout

    found = {}
    for name in git("ls-files", "-z", "--cached", "--others", "--exclude-standard").decode("utf-8").split("\0"):
        if name and (repo / name).is_file():
            found[name] = (repo / name).read_bytes().decode("utf-8", "replace")
    for line in git("rev-list", "--all", "--objects").decode("utf-8").splitlines():
        digest, _, name = line.partition(" ")
        if name and git("cat-file", "-t", digest).strip() == b"blob":
            found[f"{name} @ {digest[:10]}"] = git("cat-file", "blob", digest).decode("utf-8", "replace")
    messages = git("log", "--all", "--format=%B").decode("utf-8", "replace") if git("rev-list", "--all", "-n1") else ""
    return found | {"(commit messages)": messages}


def find(documents: dict[str, str], strings: dict[str, list[str]]) -> list[tuple[str, str, str]]:
    """-> (document, locale, shared run)"""
    owners: dict[int, dict[str, set[str]]] = {RUN: {}, RUN_CJK: {}}
    for name, text in documents.items():
        for size, index in owners.items():
            for piece in windows(normalize(text), size):
                index.setdefault(piece, set()).add(name)
    hits = {}
    for locale, texts in strings.items():
        size = RUN_CJK if locale in CJK else RUN
        for text in texts:
            for piece in windows(normalize(text), size):
                # Not quotations: file and table names, and short ASCII runs inside CJK tables.
                if piece in owners[size] and "_" not in piece and not (size == RUN_CJK and piece.isascii()):
                    for name in owners[size][piece]:
                        hits.setdefault((name, locale), piece)
    return sorted((name, locale, piece) for (name, locale), piece in hits.items())


def main(assets: Path, repo: Path) -> int:
    strings = {}
    for path in sorted((assets / "StringTables").rglob("text_*.stringtablebundle")):
        bundle = json.loads(path.read_text(encoding="utf-8"), strict=False)
        strings[path.stem[len("text_"):]] = [e.get("DefaultText") or "" for t in bundle["StringTables"] for e in t.get("Entries", [])]
    if not strings:
        raise SystemExit(f"No string tables under {assets}: nothing was checked. Build the corpus first.")
    # License texts are standard boilerplate; they share stock phrases with the game's interface.
    documents = {name: text for name, text in published(repo).items() if not Path(name).name.startswith("LICENSE")}
    hits = find(documents, strings)
    print(f"Checked {len(documents)} files and past versions against {sum(map(len, strings.values())):,} strings in {len(strings)} languages.")
    for name, locale, piece in hits:
        print(f"GAME TEXT  {name}  [{locale}]  {piece!r}")
    print("Do not publish." if hits else "No game text found.")
    return 1 if hits else 0
