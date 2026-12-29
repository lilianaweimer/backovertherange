"""Sad path tests for citing and downloading the data (site.yml citing:, dist/downloads/).

Run with:  python3 -m unittest discover tests
"""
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
    fields.update({"id": place_id, "former_names": [], "tags": [], "entries": list(entries)})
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
    """site.yml mistakes are reported instead of building a broken citation."""

    def setUp(self):
        self.folder = Path(tempfile.mkdtemp())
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
        settings = self.load("url: backovertherange.com\n")
        self.assertTrue(any("starting with https://" in problem for problem in build.problems))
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
    """Awkward text survives a round trip through the CSV files."""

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
    """The downloads stay valid when the data is thin or unusual."""

    def setUp(self):
        self.folder = Path(tempfile.mkdtemp()) / "downloads"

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

    def test_site_only_fields_stay_out(self):
        colored = place("denver-co", [entry(quote_md="Denver.", quote_html="<p>Denver.</p>")])
        colored["photos"] = [{"file": "denver.jpg"}]
        data = self.write({"denver-co": colored})
        self.assertNotIn("photos", data["places"][0])
        self.assertNotIn("quote_html", data["entries"][0])
        self.assertEqual(data["entries"][0]["quote"], "Denver.")

    def test_running_twice_overwrites_cleanly(self):
        self.write({"denver-co": place("denver-co")})
        data = self.write({})
        self.assertEqual(data["places"], [])


if __name__ == "__main__":
    unittest.main()
