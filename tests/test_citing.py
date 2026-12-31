"""Sad path tests for citing and downloading the data. Run: python3 -m unittest discover tests"""
import csv
import io
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import build  # noqa: E402

CITING = {key: f"<{key}>" for key in build.SITE_WORDS["citing"]}
CITING["dataset_citation"] = "Back Over the Range. Dataset, version {version}. {address}"


def site(**changes):
    settings = {"url": "https://example.org/", "license": "CC BY 4.0", "license_url": "", "citing": CITING}
    settings.update(changes)
    return settings


def guide():
    return {field: "" for field in build.GUIDE_FIELDS} | {"id": "wood-1889"}


def place(place_id, entries=()):
    fields = {field: "" for field in build.PLACE_FIELDS}
    fields.update({"id": place_id, "former_names": [], "tags": [], "entries": list(entries), "notes_md": ""})
    return fields


def entry(**changes):
    fields = {field: "" for field in build.ENTRY_FIELDS if field not in ("place", "quote")}
    fields.update({"guide": "wood-1889", "mention": False, "facts": [], "quote_md": ""})
    fields.update(changes)
    return fields


def read_csv(path):
    with open(path, encoding="utf-8-sig", newline="") as file:
        return list(csv.DictReader(file))


class SettingsTest(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.folder = Path(temporary.name)
        (self.folder / "data").mkdir()
        self.saved = build.ROOT, build.DATA
        build.ROOT, build.DATA = self.folder, self.folder / "data"
        build.problems.clear()

    def tearDown(self):
        build.ROOT, build.DATA = self.saved
        build.problems.clear()

    def load(self, text):
        (self.folder / "data" / "site.yml").write_text(text, encoding="utf-8")
        return build.load_site_settings()

    def test_missing_citing_words_are_each_reported(self):
        self.load("citing:\n  heading: Cite this page\n")
        missing = [problem for problem in build.problems if "under 'citing:'" in problem]
        self.assertEqual(len(missing), len(build.SITE_WORDS["citing"]) - 1)

    def test_citing_that_is_not_a_list_of_lines_is_reported(self):
        self.load("citing: Cite this page\n")
        self.assertTrue(any("citing should be a list" in problem for problem in build.problems))

    def test_address_without_https_is_reported_and_dropped(self):
        for address in ("backovertherange.com", "http://backovertherange.com"):
            build.problems.clear()
            settings = self.load(f"url: {address}\n")
            self.assertTrue(any("starting with https://" in problem for problem in build.problems), address)
            self.assertEqual(settings["url"], "")

    def test_address_gets_one_trailing_slash(self):
        self.assertEqual(self.load("url: https://example.org\n")["url"], "https://example.org/")
        self.assertEqual(self.load("url: https://example.org//\n")["url"], "https://example.org/")

    def test_license_link_without_a_license_name_is_reported(self):
        self.load("license_url: https://creativecommons.org/licenses/by/4.0/\n")
        self.assertTrue(any("license is empty" in problem for problem in build.problems))

    def test_broken_yaml_is_reported_not_crashed(self):
        settings = self.load("citing: [unclosed\n")
        self.assertTrue(any("isn't valid YAML" in problem for problem in build.problems))
        self.assertEqual(settings["url"], "")


class CsvTest(unittest.TestCase):
    def test_commas_quotes_line_breaks_and_accents(self):
        awkward = 'The Grand Cañon, "the finest";\nsecond line'
        rows = list(csv.reader(io.StringIO(build.csv_text(["quote"], [[awkward]]))))
        self.assertEqual(rows, [["quote"], [awkward]])

    def test_lists_and_true_false(self):
        self.assertEqual(build.csv_cell([]), "")
        self.assertEqual(build.csv_cell(["Sisson", "Strawberry Valley"]), "Sisson; Strawberry Valley")
        self.assertEqual(build.csv_cell(False), "no")
        self.assertEqual(build.csv_cell(True), "yes")


class DownloadsTest(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.folder = Path(temporary.name) / "downloads"

    def write(self, places, **settings):
        build.write_downloads(site(**settings), {"wood-1889": guide()}, places, "2026-12-29", self.folder)
        return json.loads((self.folder / f"{build.DOWNLOAD_NAME}.json").read_text(encoding="utf-8"))

    def test_no_places_at_all(self):
        data = self.write({})
        self.assertEqual(data["places"], [])
        self.assertEqual(read_csv(self.folder / f"{build.DOWNLOAD_NAME}-entries.csv"), [])

    def test_place_with_no_entries_is_listed_without_entry_rows(self):
        data = self.write({"st-joseph-mo": place("st-joseph-mo")})
        self.assertEqual([row["id"] for row in data["places"]], ["st-joseph-mo"])
        self.assertEqual(data["entries"], [])

    def test_illustration_only_and_mention_entries_have_an_empty_quote(self):
        entries = [entry(illustration="Cathedral Spires"), entry(mention=True)]
        self.write({"cathedral-spires-co": place("cathedral-spires-co", entries)})
        rows = read_csv(self.folder / f"{build.DOWNLOAD_NAME}-entries.csv")
        self.assertEqual([row["quote"] for row in rows], ["", ""])
        self.assertEqual(rows[0]["illustration"], "Cathedral Spires")
        self.assertEqual(rows[1]["mention"], "yes")

    def test_no_address_leaves_no_dangling_space_in_the_citation(self):
        data = self.write({}, url="")
        self.assertEqual(data["about"]["cite_as"], "Back Over the Range. Dataset, version 2026-12-29.")

    def test_no_license_is_written_as_empty_not_missing(self):
        data = self.write({}, license="")
        self.assertEqual(data["about"]["license"], "")

    def test_place_notes_are_kept_without_html(self):
        noted = place("glade-co")
        noted["notes_md"] = "Estimated halfway between *two* stations."
        data = self.write({"glade-co": noted})
        self.assertEqual(data["places"][0]["notes"], "Estimated halfway between *two* stations.")

    def test_site_only_fields_stay_out(self):
        colored = place("denver-co", [entry(quote_md="Denver.", quote_html="<p>Denver.</p>")])
        colored["photos"] = [{"file": "denver.jpg"}]
        data = self.write({"denver-co": colored})
        self.assertNotIn("photos", data["places"][0])
        self.assertNotIn("quote_html", data["entries"][0])
        self.assertEqual(data["entries"][0]["quote"], "Denver.")

    def test_very_long_quote_and_many_places_survive_both_formats(self):
        long_quote = "Thence\nwestward " * 5000 + "\n\n| Miles |\n| --- |\n| 5 |"
        places = {f"place-{number}": place(f"place-{number}", [entry(quote_md=long_quote)])
                  for number in range(500)}
        data = self.write(places)
        self.assertEqual(len(data["entries"]), 500)
        rows = read_csv(self.folder / f"{build.DOWNLOAD_NAME}-entries.csv")
        self.assertEqual(len(rows), 500)
        self.assertEqual(rows[0]["quote"], long_quote)

    def test_csv_files_start_with_the_mark_excel_needs_for_accents(self):
        self.write({})
        for name in build.CSV_NAMES:
            start = (self.folder / f"{build.DOWNLOAD_NAME}-{name}.csv").read_bytes()[:3]
            self.assertEqual(start, b"\xef\xbb\xbf", name)

    def test_running_twice_overwrites_cleanly(self):
        self.write({"denver-co": place("denver-co")})
        data = self.write({})
        self.assertEqual(data["places"], [])


class AboutPageTest(unittest.TestCase):
    def fill(self, text, **settings):
        return build.fill_citing_placeholders(text, site(**settings), "2026-12-29")

    def test_license_with_and_without_a_link(self):
        self.assertEqual(self.fill("{{license}}"), "CC BY 4.0")
        linked = self.fill("{{license}}", license_url="https://creativecommons.org/licenses/by/4.0/")
        self.assertEqual(linked, "[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)")

    def problems_for_about(self, about_text, **settings):
        """The check's problems when About reads about_text, with the given settings."""
        folder = Path(self.enterContext(tempfile.TemporaryDirectory()))
        (folder / "content").mkdir()
        (folder / "content" / "about.md").write_text(about_text, encoding="utf-8")
        (folder / "content" / "learn-more.md").write_text("# Learn more\n")
        saved = build.ROOT, build.CONTENT
        build.ROOT, build.CONTENT = folder, folder / "content"
        self.addCleanup(lambda: (setattr(build, "ROOT", saved[0]), setattr(build, "CONTENT", saved[1])))
        build.problems.clear()
        self.addCleanup(build.problems.clear)
        settings = {"contact_email": "", "citing": CITING | {"about_section": "using-and-citing-this-data"}} | settings
        build.load_pages(site(**settings), {})
        return list(build.problems)

    def test_no_license_while_about_offers_reuse_is_reported(self):
        problems = self.problems_for_about("## Using and citing this data\n\nUnder {{license}}.\n", license="")
        self.assertTrue(any("license is empty" in problem for problem in problems))

    def test_real_about_page_without_its_reuse_paragraph_passes_with_no_license(self):
        about = (build.ROOT / "content" / "about.md").read_text(encoding="utf-8")
        paragraphs = [paragraph for paragraph in about.split("\n\n")
                      if "{{license}}" not in paragraph or paragraph.lstrip().startswith("<!--")]
        self.assertIn("{{license}}", paragraphs[0], "the note at the top of about.md should still name it")
        problems = self.problems_for_about("\n\n".join(paragraphs), license="", license_url="")
        self.assertEqual(problems, [])

    def test_citing_section_missing_from_about_is_reported(self):
        problems = self.problems_for_about("## Citing the data\n\nText.\n")
        self.assertTrue(any("about_section: using-and-citing-this-data" in problem for problem in problems))

    def test_about_with_no_citing_section_name_set_is_not_checked(self):
        problems = self.problems_for_about("## Anything\n\nText.\n", citing=CITING | {"about_section": ""})
        self.assertEqual(problems, [])

    def test_unknown_placeholder_in_an_editor_note_is_not_reported(self):
        problems = self.problems_for_about(
            "<!-- {{old_download_link}} was retired -->\n\n## Using and citing this data\n\nText.\n")
        self.assertEqual(problems, [])

    def test_misspelled_placeholder_is_reported(self):
        problems = self.problems_for_about("## Using and citing this data\n\n[JSON]({{download_jsno}})\n")
        self.assertTrue(any("{{download_jsno}}" in problem for problem in problems))

    def test_placeholder_with_spaces_or_dashes_is_reported(self):
        for typed in ("{{ license }}", "{{download-json}}", "{{Download JSON}}"):
            problems = self.problems_for_about(f"## Using and citing this data\n\n{typed}\n")
            self.assertTrue(any(typed in problem for problem in problems), typed)

    def test_project_citation_matches_the_download_and_has_no_dangling_space(self):
        self.assertEqual(self.fill("{{dataset_citation}}", url=""), "Back Over the Range. Dataset, version 2026-12-29.")

    def test_download_addresses_are_the_files_that_get_written(self):
        folder = Path(self.enterContext(tempfile.TemporaryDirectory())) / "downloads"
        build.write_downloads(site(), {}, {}, "2026-12-29", folder)
        written = sorted("downloads/" + file.name for file in folder.iterdir())
        self.assertEqual(sorted(build.download_addresses().values()), written)
        filled = self.fill("[guides]({{download_guides}})")
        self.assertEqual(filled, f"[guides](downloads/{build.DOWNLOAD_NAME}-guides.csv)")


class UnwrapTest(unittest.TestCase):
    def test_wrapped_lines_become_one_line(self):
        self.assertEqual(build.unwrap_lines("one of those great\nirrigating ditches"),
                         "one of those great irrigating ditches")

    def test_paragraphs_and_deliberate_line_breaks_stay(self):
        self.assertEqual(build.unwrap_lines("First.\n\nSecond."), "First.\n\nSecond.")
        self.assertEqual(build.unwrap_lines("A poem line  \nnext\nline"), "A poem line  \nnext line")
        self.assertEqual(build.unwrap_lines("one\\\ntwo\nthree"), "one\\\ntwo three")

    def test_tables_keep_their_rows(self):
        table = "| Miles | Place |\n| --- | --- |\n| 5 | Manitou |"
        self.assertEqual(build.unwrap_lines("Distances:\nfrom Denver.\n\n" + table),
                         "Distances: from Denver.\n\n" + table)

    def test_lists_quotes_headings_and_code_keep_their_lines(self):
        for block in ("- one\n- two", "1. one\n2. two", "> said\n> he", "### Note\nbelow",
                      "```\ncode\n\nmore code\n```", "<table>\n<tr></tr>\n</table>"):
            self.assertEqual(build.unwrap_lines(block), block, block)

    def test_nested_blocks_as_prettier_writes_them_keep_their_lines(self):
        for block in ("1. Take the trail:\n\n   ```\n   Manitou to Ute Pass\n   Ute Pass to Green\n   ```",
                      "- one\n\n  - sub a\n  - sub b",
                      "See [Wood][w].\n\n[w]: https://example.org/wood\n[i]: https://example.org/ingersoll",
                      "Note.[^1]\n\n[^1]: first\n[^2]: second",
                      "<!--\nCheck\nthis date\n-->", "<PRE>\nMiles  Place\n5      Manitou\n</PRE>"):
            self.assertEqual(build.unwrap_lines(block), block, block)

    def test_blank_lines_inside_a_code_fence_keep_every_line(self):
        for fence in ("```", "~~~"):
            block = (f"{fence}\nMiles  Place\n\n5      Manitou\n12     Green Mountain Falls\n\n"
                     f"20     Divide\n{fence}")
            self.assertEqual(build.unwrap_lines(block), block, fence)

    def test_indented_code_keeps_its_lines(self):
        block = "Distances:\n\n    Manitou      5\n    Divide      20"
        self.assertEqual(build.unwrap_lines(block), block)

    def test_definitions_that_prettier_wrapped_keep_their_lines(self):
        block = ('[w]: https://example.org/wood\n[i]:\n  https://example.org/ingersoll\n'
                 '  "The Ingersoll guide to the Rocky Mountains, eighteen eighty three edition"\n'
                 "[c]: https://example.org/c")
        self.assertEqual(build.unwrap_lines(block), block)

    def test_prose_that_only_looks_like_markup_is_still_unwrapped(self):
        self.assertEqual(build.unwrap_lines("Engine\n#12 pulled the train."), "Engine #12 pulled the train.")
        self.assertEqual(build.unwrap_lines("Water\n<sup>1</sup> here."), "Water <sup>1</sup> here.")
        self.assertEqual(build.unwrap_lines("The sign read\n[sic]: no wood\nfor sale."),
                         "The sign read [sic]: no wood for sale.")
        self.assertEqual(build.unwrap_lines("[illegible]:\nthe ford\nwas deep"), "[illegible]: the ford was deep")

    def test_real_table_entry_keeps_every_row(self):
        path = build.ROOT / "data" / "entries" / "wood-1889" / "02-denver-to-pueblo" / "manitou-co.md"
        if not path.exists():
            self.skipTest("the Manitou entry with a table has moved")
        body = path.read_text(encoding="utf-8").split("---", 2)[2].strip()
        table_rows = [line for line in body.split("\n") if line.startswith("|")]
        self.assertGreater(len(table_rows), 2)
        unwrapped = build.unwrap_lines(body).split("\n")
        for row in table_rows:
            self.assertIn(row, unwrapped)

    def test_empty_passage(self):
        self.assertEqual(build.unwrap_lines(""), "")


class LineKindTest(unittest.TestCase):
    def check(self, test, matches, non_matches):
        for line in matches:
            self.assertTrue(test(line), line)
        for line in non_matches:
            self.assertFalse(test(line), line)

    def test_fences(self):
        self.check(build.is_fence, ["```", "~~~", "   ```python"], ["    ```", "``", "text ```"])

    def test_lists_quotes_and_tables(self):
        self.check(build.is_list_quote_or_table, ["- item", "  * item", "+ item", "2. item", "10) item", "> said",
                                                  "| a | b |"],
                   ["-item", "1880.The", ") no number", ". no number", "1.5 miles", "3.x", "Plain text"])

    def test_headings(self):
        self.check(build.is_heading, ["# Title", "###### Six", "##"], ["#12 pulled", "####### Seven", "Title #"])

    def test_html_blocks(self):
        self.check(build.is_html_block, ["<table>", "</PRE>", "<p class=x>", "<pre>", "<!-- note"],
                   ["<sup>1</sup>", "<pueblo>", "<divx>", "<p_x>", "text <table>"])

    def test_structured_lines_include_indented_code(self):
        self.check(build.is_structured_line, ["    code", "\tcode", "- item"], ["   three spaces", "Plain"])

    def test_definitions(self):
        self.check(build.is_definition, ["[w]: https://example.org", "[^1]: note", "[i]:", "   [w]: x"],
                   ["[sic]:no space", "[]: empty", "[w] : x", "    [w]: x", "text [w]: x"])

    def test_placeholders(self):
        self.assertEqual(build.placeholders_in("{{a}} and {{ b-c }} and {{{d}}}"), ["{{a}}", "{{ b-c }}", "{{d}}"])
        self.assertEqual(build.placeholders_in("{{x{y}} {{a}b}} {single} {{open"), [])

    def test_comments_removed_and_an_unclosed_one_kept(self):
        self.assertEqual(build.without_comments("a<!-- one -->b<!--\ntwo\n-->c"), "abc")
        self.assertEqual(build.without_comments("a<!-- open"), "a<!-- open")


class BuildOutputTest(unittest.TestCase):
    def test_quote_md_stays_out_of_the_site_data(self):
        dist = build.DIST
        if not (dist / "data.json").exists():
            self.skipTest("run python3 scripts/build.py first")
        files = [dist / "data.json", *sorted((dist / "places").glob("*.json"))]
        for path in files:
            text = path.read_text(encoding="utf-8")
            self.assertNotIn('"quote_md"', text, path.name)
            self.assertNotIn('"notes_md"', text, path.name)


if __name__ == "__main__":
    unittest.main()
