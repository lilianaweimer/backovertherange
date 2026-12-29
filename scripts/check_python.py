#!/usr/bin/env python3
"""Check this repository's own Python code for short names and crowded lines.

    python3 scripts/check_python.py    # or `npm run lint`, which checks the JavaScript too

This is a small script because the usual tools leave gaps: Ruff has no name-length
rule, and Pylint skips the names in lambdas and in loops outside a function.
"""

import ast
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FOLDERS = [ROOT / "scripts", ROOT / "tests"]
MIN_NAME_LENGTH = 3
# Short names that are fine. Add one only if it reads clearly on its own.
ALLOWED_NAMES = {"i", "id", "x", "y", "_"}


def new_name(node):
    """Return the name this piece of code creates, if it creates one."""
    if isinstance(node, ast.Name) and isinstance(node.ctx, ast.Store):
        return node.id
    if isinstance(node, ast.arg):
        return node.arg
    if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef, ast.ExceptHandler)):
        return node.name
    return None


def find_problems(code):
    """Return a (line number, message) pair for each problem, in line order.

    Takes the file's raw bytes, so a file that isn't UTF-8 is reported like any other problem.
    """
    try:
        tree = ast.parse(code)
    except SyntaxError as error:
        return [(error.lineno or 1, f"can't be read as Python: {error.msg}")]
    # Python counts columns in bytes too, so an accented letter doesn't throw off the slice below.
    lines = code.splitlines()
    problems = []
    for node in ast.walk(tree):
        name = new_name(node)
        if name and len(name) < MIN_NAME_LENGTH and name not in ALLOWED_NAMES:
            problems.append((node.lineno, f"the name '{name}' is too short; write it out"))
        if isinstance(node, ast.stmt) and lines[node.lineno - 1][: node.col_offset].strip():
            problems.append((node.lineno, "put this statement on its own line"))
    return sorted(problems)


def main(folders):
    files = sorted(path for folder in folders for path in Path(folder).rglob("*.py"))
    if not files:
        print("No Python files found to check.")
        return 1
    failed = False
    for path in files:
        for line, message in find_problems(path.read_bytes()):
            print(f"{os.path.relpath(path)}:{line}: {message}")
            failed = True
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main(FOLDERS))
