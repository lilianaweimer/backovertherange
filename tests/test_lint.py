"""Check that `npm run lint` catches the names and braces the code rules ask for.

    npm test

Each test hands a snippet to the real check, so a settings change that quietly
stops catching something fails here.
"""

import contextlib
import io
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

import check_python  # needs the path above


def check_javascript(code):
    """Run ESLint on a snippet and return its exit code and output."""
    command = ["npx", "eslint", "--stdin", "--stdin-filename", "site/snippet.js"]
    result = subprocess.run(command, input=code, capture_output=True, text=True, cwd=ROOT)
    return result.returncode, result.stdout + result.stderr


def find_python_problems(code):
    return check_python.find_problems(code.encode("utf-8"))


class JavaScriptTest(unittest.TestCase):
    def assert_fails(self, result, message):
        exit_code, output = result
        self.assertNotEqual(exit_code, 0, output)
        self.assertIn(message, output)

    def test_short_names_fail(self):
        snippets = {
            "variable": "const p = 1;",
            "two letters": "const el = 1;",
            "parameter": "places.map((p) => p.name);",
            "function": "function g() {}",
            "caught error": "try { load(); } catch (e) { report(e); }",
            "destructured": "const [a, second] = places;",
        }
        for kind, code in snippets.items():
            with self.subTest(kind):
                self.assert_fails(check_javascript(code), "id-length")

    def test_missing_braces_fail(self):
        snippets = {
            "if": "if (place) show(place);",
            "early return": "function show(place) { if (!place) return; draw(place); }",
            "else": "if (place) { show(place); } else hide();",
            "loop": "for (const place of places) show(place);",
        }
        for kind, code in snippets.items():
            with self.subTest(kind):
                self.assert_fails(check_javascript(code), "curly")

    def test_broken_code_fails(self):
        self.assert_fails(check_javascript("if (place {"), "Parsing error")

    def test_edge_cases_pass(self):
        snippets = {
            "empty file": "",
            "only a comment": "// p = 1",
            "three letters": "const map = 1;",
            "very long name": f"const {'a' * 500} = 1;",
            "rule breaks inside text": 'const text = "if (p) return;";',
        }
        for kind, code in snippets.items():
            with self.subTest(kind):
                exit_code, output = check_javascript(code)
                self.assertEqual(exit_code, 0, output)

    def test_allowed_short_names_pass(self):
        code = """
            const $ = (id) => document.getElementById(id);
            const esc = (value) => String(value);
            for (let i = 0; i < 3; i++) {
              $("map").append(esc(event.x));
            }
            const moveTo = (x, y) => draw(x, y);
        """
        exit_code, output = check_javascript(code)
        self.assertEqual(exit_code, 0, output)


class PythonTest(unittest.TestCase):
    def test_short_names_fail(self):
        snippets = {
            "variable": "p = load()",
            "two letters": "el = load()",
            "parameter": "def show(p):\n    print(p)",
            "lambda": "places.sort(key=lambda p: p.name)",
            "function": "def g():\n    load()",
            "caught error": "try:\n    load()\nexcept OSError as e:\n    report(e)",
            "comprehension": "names = [p.name for p in places]",
            "loop": "for p in places:\n    print(p)",
            "with": "with open('places') as f:\n    f.read()",
        }
        for kind, code in snippets.items():
            with self.subTest(kind):
                problems = find_python_problems(code)
                self.assertEqual(len(problems), 1, problems)
                self.assertIn("is too short", problems[0][1])

    def test_single_line_bodies_fail(self):
        snippets = {
            "if": "if place: show(place)",
            "early return": "def show(place):\n    if not place: return\n    draw(place)",
            "else": "if place:\n    show(place)\nelse: hide()",
            "after an accent": "if name == 'Cañon': show(name)",
        }
        for kind, code in snippets.items():
            with self.subTest(kind):
                problems = find_python_problems(code)
                self.assertEqual(len(problems), 1, problems)
                self.assertIn("its own line", problems[0][1])

    def test_problem_names_its_line(self):
        self.assertEqual(find_python_problems("name = 1\np = 2")[0][0], 2)

    def test_broken_code_fails(self):
        self.assertIn("can't be read", find_python_problems("name = 1\ndef show(:")[0][1])

    def test_good_code_passes(self):
        code = """
for i, place in enumerate(places):
    if place.x:
        show(place)
    elif i:
        hide(place)
    else:
        place.y = 1
for x, y in points:
    draw(x, y)
"""
        self.assertEqual(find_python_problems(code), [])

    def test_edge_cases_pass(self):
        snippets = {
            "empty file": "",
            "only a comment": "# p = 1",
            "three letters": "map = 1",
            "very long name": f"{'a' * 500} = 1",
            "rule breaks inside text": 'text = """\nif p: return\n"""',
            "invisible mark some editors add at the start": "\ufeffname = 1",
        }
        for kind, code in snippets.items():
            with self.subTest(kind):
                self.assertEqual(find_python_problems(code), [])

    def test_command_reports_the_file_and_fails(self):
        files = {
            "short name": b"p = 1\n",
            "not UTF-8": b"name = '\xff'\n",
            "empty byte": b"name = 1\x00",
        }
        for kind, code in files.items():
            with self.subTest(kind), tempfile.TemporaryDirectory() as folder:
                Path(folder, "good.py").write_bytes(b"name = 1\n")
                Path(folder, "bad.py").write_bytes(code)
                output = io.StringIO()
                with contextlib.redirect_stdout(output):
                    exit_code = check_python.main([folder])
                self.assertEqual(exit_code, 1)
                self.assertIn("bad.py:1: ", output.getvalue())
                self.assertNotIn("good.py", output.getvalue())

    def test_command_fails_when_there_is_nothing_to_check(self):
        with tempfile.TemporaryDirectory() as folder:
            with contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(check_python.main([folder]), 1)


if __name__ == "__main__":
    unittest.main()
