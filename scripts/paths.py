"""The project's folders, shared by the scripts."""

from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
CONTENT = ROOT / "content"
SITE = ROOT / "site"
DIST = ROOT / "dist"
