"""Where one build reads and writes. Set once by the CLI; nothing here points at the repository."""

from __future__ import annotations

from pathlib import Path


class Workspace:
    ROOT: Path
    ASSETS: Path
    DOCS: Path
    SITE: Path
    DATA: Path
    GAME_DATA: Path

    def use(self, root: Path) -> None:
        self.ROOT = Path(root).resolve()
        self.ASSETS = self.ROOT / "assets"      # verified copies of game files
        self.DOCS = self.ROOT / "reports"       # validation reports and catalogs
        self.SITE = self.ROOT / "site"          # viewer + generated data
        self.DATA = self.SITE / "data"
        self.GAME_DATA = self.ASSETS / "GameData/Pentiment_Data/StreamingAssets/design/gamedata/bundle.gamedatabundle"
        for folder in (self.ASSETS, self.DOCS, self.DATA):
            folder.mkdir(parents=True, exist_ok=True)

    def relative(self, path: Path) -> str:
        return path.relative_to(self.ROOT).as_posix()


ws = Workspace()


def files(folder: Path, pattern: str) -> list[Path]:
    """Sorted the same way on every OS, so generated indexes are reproducible."""
    return sorted(folder.rglob(pattern), key=lambda p: p.as_posix().lower())
