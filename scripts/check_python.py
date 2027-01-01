#!/usr/bin/env python3
"""Check the Python code for short names and crowded lines, as part of `npm run lint`."""

# Ruff has no name-length rule, and Pylint misses names in lambdas and top-level loops.

import ast
import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FOLDERS = [ROOT / "scripts", ROOT / "tests"]
NAME_RULES = json.loads((ROOT / "name-rules.json").read_text(encoding="utf-8"))


def new_name(node):
    if isinstance(node, ast.Name) and isinstance(node.ctx, ast.Store):
        return node.id
    if isinstance(node, ast.arg):
        return node.arg
    if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef, ast.ExceptHandler)):
        return node.name
    return None


def find_problems(code):
    """Return a (line number, message) pair for each problem, in line order."""
    try:
        tree = ast.parse(code)
    except SyntaxError as error:
        return [(error.lineno or 1, f"can't be read as Python: {error.msg}")]
    # `code` is bytes because Python counts col_offset in bytes.
    lines = code.splitlines()
    problems = []
    for node in ast.walk(tree):
        name = new_name(node)
        too_short = name and len(name) < NAME_RULES["minLength"]
        if too_short and name not in NAME_RULES["allowedShortNames"]:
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
