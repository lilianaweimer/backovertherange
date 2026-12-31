#!/usr/bin/env python3
"""Check the data files and build the site.

    python scripts/build.py           # check + build into dist/
    python scripts/build.py --check   # check only, write nothing

Reads:
    data/site.yml         site-wide settings: tagline, marquee, contact, visitor counter
    content/*.md          the About and Learn more pages
    data/guides.yml
    data/places/<place-id>.md                 (subfolders allowed, e.g. places/colorado/denver-co.md)
    data/entries/<guide-id>/<place-id>.md     (subfolders allowed inside the guide's folder)
    data/illustrations/<collection-id>.yml   (one per book or collection; items can be in several via also_in)
Writes:
    dist/                 a copy of site/ plus...
    dist/data.json        every guide, place and entry, ready for the map
    dist/downloads/       the same data for others to reuse and cite: one JSON
                          file and three CSV files (guides, places, entries)

Every problem is reported in plain words with the file it is in. If any
problem is found, the script stops with an error so nothing broken goes live.
"""

import csv
import datetime
import io
import hashlib
import html
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

import markdown
import yaml

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
SITE = ROOT / "site"
DIST = ROOT / "dist"
CONTENT = ROOT / "content"
IMAGES = SITE / "images"

# The fixed lists. Add a value here if you need a new one; the map colors
# labels in site/app.js (STATUS_LABELS).
CATEGORIES = {"town", "depot", "natural-feature", "building", "resort", "mine", "route", "other"}
STATUSES = {"extant", "thriving", "transformed", "renamed", "absorbed", "declined", "ghost-town", "gone", "unknown"}
PRECISIONS = {"exact", "approximate", "unknown"}
COLLECTION_KINDS = {"book", "artist", "archive"}
COLOR_PATTERN = re.compile(r"^#[0-9a-fA-F]{6}$")

ID_PATTERN = re.compile(r"^[a-z0-9]+(-[a-z0-9]+)*$")
FRONTMATTER = re.compile(r"^---\s*\n(.*?)\n---\s*\n?(.*)$", re.DOTALL)

problems = []


def problem(path, message):
    problems.append(f"{path.relative_to(ROOT)}: {message}")


def read_markdown_file(path):
    """Return (fields, body) from a file with --- fields --- at the top."""
    text = path.read_text(encoding="utf-8")
    match = FRONTMATTER.match(text)
    if not match:
        problem(path, "the file must start with a line '---', then the fields, then another '---'.")
        return None, ""
    try:
        fields = yaml.safe_load(match.group(1)) or {}
    except yaml.YAMLError as error:
        mark = getattr(error, "problem_mark", None)
        where = f" (around line {mark.line + 2})" if mark else ""
        problem(path, f"the fields at the top could not be read{where}. "
                      "Check for a missing space after a colon, or a value containing ': ' that needs quotes.")
        return None, ""
    if not isinstance(fields, dict):
        problem(path, "the fields at the top should be lines like 'name: Seattle'.")
        return None, ""
    return fields, match.group(2).strip()


def to_html(body):
    return markdown.markdown(body, extensions=["tables"]) if body else ""


def page_html(body):
    """Markdown for whole pages: ## headings get ids so the page can link to them."""
    return markdown.markdown(body, extensions=["toc", "tables"]) if body else ""


def read_more(path, value, label):
    """Optional 'read_more' list: one citation per item, Markdown allowed (italics, links)."""
    if value in (None, ""):
        return []
    if not isinstance(value, list):
        problem(path, f"{label}'read_more' should be a list, one item per line starting with '  - '.")
        return []
    items = []
    for i, item in enumerate(value, start=1):
        text = plain(item)
        if not text:
            continue
        if isinstance(item, dict):
            problem(path, f"{label}read_more item #{i} has a ': ' in it. Wrap the whole line in quotes.")
            continue
        html = markdown.markdown(text).strip()
        if html.startswith("<p>") and html.endswith("</p>"):
            html = html[3:-4]
        items.append(html)
    return items


def check_image(path, file_name):
    """Images live in site/images/. Return the path the site uses, or '' if missing."""
    name = plain(file_name)
    if not name:
        return ""
    if not (IMAGES / name).is_file():
        problem(path, f"image '{name}' isn't in site/images/. Upload it there, or check the spelling.")
        return ""
    return "images/" + name


def visited_value(path, value):
    """'yes', a year, a year and month, or a full date. Returns '' when not visited."""
    if value is None or value is False or plain(value).lower() in ("", "no"):
        return ""
    if value is True or plain(value).lower() == "yes":
        return "yes"
    text = plain(value)
    if re.fullmatch(r"\d{4}(-\d{2}(-\d{2})?)?", text):
        return text
    problem(path, f"'visited: {text}' isn't something the site understands. Use yes, a year (2018), "
                  "a year and month (2018-07), or a full date (2018-07-10).")
    return ""


def plain(value):
    """YAML turns dates and numbers into objects; the site wants text."""
    if value is None:
        return ""
    if isinstance(value, (datetime.date, datetime.datetime)):
        return value.isoformat()
    return str(value).strip()


def load_guides():
    path = DATA / "guides.yml"
    try:
        raw = yaml.safe_load(path.read_text(encoding="utf-8")) or []
    except yaml.YAMLError:
        problem(path, "could not be read. Check indentation: each guide starts with '- id:'.")
        return {}
    guides = {}
    for i, guide in enumerate(raw, start=1):
        if not isinstance(guide, dict):
            problem(path, f"guide #{i} is not in the expected format.")
            continue
        gid = plain(guide.get("id"))
        label = gid or f"guide #{i}"
        if not ID_PATTERN.match(gid):
            problem(path, f"{label}: id must be lowercase letters, numbers and dashes, e.g. wood-1889.")
            continue
        if gid in guides:
            problem(path, f"{gid}: this id is used twice.")
        for field in ("title", "author", "year"):
            if not plain(guide.get(field)):
                problem(path, f"{gid}: '{field}' is missing.")
        # Any words you like, e.g. "Railroad guide" or "Route 66 guide". Guides with
        # the same kind are grouped together, so spell it the same way each time.
        kind = plain(guide.get("kind")) or "Other"
        color = plain(guide.get("color"))
        complete = guide.get("complete", False)
        if complete not in (True, False, None, ""):
            problem(path, f"{gid}: 'complete' should be true (every page has been entered) or left out.")
            complete = False
        if color and not COLOR_PATTERN.match(color):
            problem(path, f"{gid}: color '{color}' should look like #9C2A1F (a # and six letters or numbers).")
            color = ""
        guides[gid] = {
            "id": gid,
            "title": plain(guide.get("title")),
            "short_title": plain(guide.get("short_title")) or plain(guide.get("title")),
            "author": plain(guide.get("author")),
            "year": plain(guide.get("year")),
            "first_published": plain(guide.get("first_published")),
            "publisher": plain(guide.get("publisher")),
            "scan_url": plain(guide.get("scan_url")),
            "hathitrust_url": plain(guide.get("hathitrust_url")),
            "kind": kind,
            "color": color,
            "covers": plain(guide.get("covers")),
            # true once every page has been entered; until then Compare shows "—" rather than
            # "Not in this guide" for places it hasn't reached.
            "complete": complete is True,
            "cover": check_image(path, guide.get("cover")),
            "summary_html": to_html(plain(guide.get("summary"))),
            "notes": plain(guide.get("notes")),
            "read_more": read_more(path, guide.get("read_more"), f"{gid}: "),
        }
    return guides


def as_list(value):
    if value is None or value == "":
        return []
    if isinstance(value, list):
        return [plain(item) for item in value if plain(item)]
    return [plain(value)]


def load_photos(path, raw):
    photos = []
    for i, photo in enumerate(raw or [], start=1):
        if isinstance(photo, str):
            photo = {"file": photo}
        if not isinstance(photo, dict) or not plain(photo.get("file")):
            problem(path, f"photo #{i} needs a 'file:' line, e.g. - file: tahoe-2018.jpg")
            continue
        src = check_image(path, photo.get("file"))
        if src:
            photos.append({"src": src, "caption": plain(photo.get("caption"))})
    return photos


def load_places():
    places = {}
    seen = {}  # place id -> file, to catch the same name used in two folders
    # Subfolders are only for filing: the id is the file name, wherever the file sits.
    # Sorted by file name, so moving a file between folders doesn't change the order.
    for path in sorted((DATA / "places").rglob("*.md"), key=lambda file_path: (file_path.name, file_path)):
        pid = path.stem
        if not ID_PATTERN.match(pid):
            problem(path, "file name must be lowercase letters, numbers and dashes, e.g. seattle-wa.md.")
            continue
        if pid in seen:
            problem(path, f"another place file has the same name: {seen[pid].relative_to(ROOT)}. "
                          "Each place file needs its own name, even in different folders. "
                          "Rename one (e.g. springfield-il.md and springfield-mo.md).")
            continue
        seen[pid] = path
        fields, body = read_markdown_file(path)
        if fields is None:
            continue
        name = plain(fields.get("name"))
        if not name:
            problem(path, "'name' is missing.")
        parent = plain(fields.get("parent"))
        lat, lon = fields.get("lat"), fields.get("lon")
        if parent and lat in (None, "") and lon in (None, ""):
            lat = lon = None  # filled in from the parent below
        elif not isinstance(lat, (int, float)) or not isinstance(lon, (int, float)):
            problem(path, "'lat' and 'lon' must both be numbers, e.g. lat: 47.6062 and lon: -122.3321.")
            lat = lon = None
        elif not (-90 <= lat <= 90 and -180 <= lon <= 180):
            problem(path, "'lat' must be between -90 and 90 and 'lon' between -180 and 180. Are they swapped?")
            lat = lon = None
        precision = plain(fields.get("precision")) or "exact"
        if precision not in PRECISIONS:
            problem(path, f"precision '{precision}' should be one of: {', '.join(sorted(PRECISIONS))}.")
        category = plain(fields.get("category")) or "other"
        if category not in CATEGORIES:
            problem(path, f"category '{category}' should be one of: {', '.join(sorted(CATEGORIES))}.")
        # Left blank: not researched yet (the default). "unknown" means researched, but it couldn't be established.
        status = plain(fields.get("status")) or "not-researched"
        if status not in STATUSES | {"not-researched"}:
            problem(path, f"status '{status}' should be one of: {', '.join(sorted(STATUSES))}.")
        places[pid] = {
            "id": pid,
            "name": name,
            "parent": parent,
            "region": ", ".join(as_list(fields.get("region"))),  # for display
            "regions": as_list(fields.get("region")),  # one or more, e.g. [Montana, North Dakota]
            "lat": lat,
            "lon": lon,
            "precision": precision,
            "category": category,
            "status": status,
            "status_summary": plain(fields.get("status_summary")),
            "status_source": plain(fields.get("status_source")),
            "former_names": as_list(fields.get("former_names")),
            "visited": visited_value(path, fields.get("visited")),
            "added": date_added(path),
            "coords_source": plain(fields.get("coords_source")),
            "photos": load_photos(path, fields.get("photos")),
            "tags": [tag.lower() for tag in as_list(fields.get("tags"))],
            "notes_html": to_html(body),
            "notes_md": unwrap_lines(body),  # for the downloads only; dropped from data.json
            "read_more": read_more(path, fields.get("read_more"), ""),
            "entries": [],
            "_path": path,
        }
    link_parents(places)
    for place in places.values():
        del place["_path"]
    return places


def link_parents(places):
    """Check each 'parent:' and give sub-places without lat/lon their parent's point."""
    for place in places.values():
        if place["parent"] and place["parent"] not in places:
            problem(place["_path"], f"parent '{place['parent']}' has no file in data/places/.")
            place["parent"] = ""
        elif place["parent"] == place["id"]:
            problem(place["_path"], "a place can't be its own parent.")
            place["parent"] = ""
    for place in places.values():
        seen, ancestor = {place["id"]}, place
        while ancestor["parent"]:
            ancestor = places[ancestor["parent"]]
            if ancestor["id"] in seen:
                problem(place["_path"], f"the 'parent:' lines go round in a circle through '{ancestor['id']}'.")
                place["parent"] = ""
                break
            seen.add(ancestor["id"])
    def resolve(place, depth=0):
        if place["lat"] is None and place["parent"] and depth < 50:
            parent = places[place["parent"]]
            resolve(parent, depth + 1)
            if parent["lat"] is not None:
                place["lat"], place["lon"] = parent["lat"], parent["lon"]
                if place["precision"] == "exact":
                    place["precision"] = "approximate"
                place["coords_source"] = place["coords_source"] or f"Same point as {parent['name']}"
    for place in places.values():
        resolve(place)
    for place in places.values():
        if place["lat"] is None and not problems_for(place["_path"]):
            problem(place["_path"], "'lat' and 'lon' are missing, and its parent has none to borrow.")


def problems_for(path):
    return any(problem.startswith(f"{path.relative_to(ROOT)}:") for problem in problems)


PREVIEW_WORDS = 60  # a long passage without an excerpt: shows about this many words, then folds
SENTENCE_END = re.compile(r"(?:(?<=[.!?])|(?<=[.!?][\"”’)]))\s+")


def auto_excerpt(body):
    """The preview of a long passage: whole sentences up to about PREVIEW_WORDS words from its
    first paragraph. Returns '' when the passage is short enough to show in full."""
    if len(body.split()) <= PREVIEW_WORDS * 1.5:
        return ""
    first = re.split(r"\n\s*\n", body.strip())[0]
    first = " ".join(first.split())  # rejoin the wrapped lines
    out, words = [], 0
    for sentence in SENTENCE_END.split(first):
        word_count = len(sentence.split())
        # Stop before going over, unless that would leave a very short preview.
        if out and words + word_count > PREVIEW_WORDS and (words >= PREVIEW_WORDS / 2 or words + word_count > PREVIEW_WORDS * 1.5):
            break
        out.append(sentence)
        words += word_count
    text = " ".join(out)
    if len(text.split()) > PREVIEW_WORDS * 1.5:  # one very long sentence: cut it mid-way
        text = " ".join(text.split()[:PREVIEW_WORDS]) + "…"
    return text


def first_page(page):
    match = re.match(r"\s*(\d+)", str(page))
    return int(match.group(1)) if match else 0


def load_entries(guides, places):
    count = 0
    entries_dir = DATA / "entries"
    # Sorted by guide folder, then file name, so filing into subfolders doesn't change the order.
    by_guide_then_name = lambda path: (path.relative_to(entries_dir).parts[0], path.name, path)
    for path in sorted(entries_dir.rglob("*.md"), key=by_guide_then_name):
        fields, body = read_markdown_file(path)
        if fields is None:
            continue
        # The guide is the first folder under data/entries/. Any folders below that are
        # only for filing, e.g. data/entries/wood-1889/colorado/denver-co.md.
        parts = path.relative_to(entries_dir).parts
        folder = parts[0] if len(parts) > 1 else ""
        gid = plain(fields.get("guide")) or folder
        pid = plain(fields.get("place")) or path.stem
        if not gid:
            problem(path, "this file should sit in its guide's folder, e.g. data/entries/wood-1889/.")
            continue
        if gid not in guides:
            problem(path, f"guide '{gid}' is not in data/guides.yml.")
            continue
        if folder != gid:
            problem(path, f"this file says guide '{gid}' but sits in the folder '{folder or 'entries'}'. "
                          f"Move it into data/entries/{gid}/.")
        if pid not in places:
            problem(path, f"place '{pid}' has no file. Create data/places/{pid}.md (copy templates/place.md).")
            continue
        if not plain(fields.get("page")):
            problem(path, "'page' is missing.")
        illustration = plain(fields.get("illustration"))
        facts = fields.get("facts") or []
        if isinstance(facts, str):
            facts = [facts]
        if not isinstance(facts, list) or any(isinstance(fact, dict) for fact in facts):
            problem(path, "'facts' should be a list, one line per line of the box, each starting with '  - '. "
                          "Wrap a line in quotes if it has a ': ' in it.")
            facts = []
        # No quote, picture or facts box: the guide only mentions the place by name.
        mention = not body and not illustration and not facts
        excerpt = plain(fields.get("excerpt"))
        quote_html = to_html(body)
        if excerpt:
            excerpt_html = to_html(excerpt)
        else:
            # No excerpt written: a long passage shows its first few sentences and folds away
            # the rest; a short one shows in full.
            excerpt_html = to_html(auto_excerpt(body)) if body else ""
        places[pid]["entries"].append({
            "guide": gid,
            "name_in_guide": plain(fields.get("name_in_guide")) or places[pid]["name"],
            "page": plain(fields.get("page")),
            "section": plain(fields.get("section")),
            "summary": plain(fields.get("summary")),
            "excerpt_html": excerpt_html,  # empty: the whole passage is short enough to show
            "quote_html": quote_html,
            "quote_md": unwrap_lines(body),  # for the downloads only; dropped from data.json
            "illustration": illustration,
            "image": check_image(path, fields.get("image")) if fields.get("image") else "",
            "facts": [plain(fact) for fact in facts if plain(fact)],
            "added": date_added(path),  # for the NEW! badge
            "mention": mention,
        })
        count += 1
    return count


SNIPPET = 200  # characters of plain text kept on the map for popups and Compare


def text_of(fragment):
    """Plain text from an HTML fragment, for snippets."""
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", fragment or ""))).strip()


def split_out_details(places):
    """Move each place's long text out of the map data. Returns {place id: details}."""
    details = {}
    for place in places:
        place_details = {"notes_html": place.pop("notes_html", ""), "entries": []}
        for entry in place["entries"]:
            quote_html, excerpt_html = entry.pop("quote_html"), entry.pop("excerpt_html")
            place_details["entries"].append({"quote_html": quote_html, "excerpt_html": excerpt_html})
            entry["has_text"] = bool(quote_html)
            text = text_of(excerpt_html or quote_html)
            entry["snippet"] = text if len(text) <= SNIPPET else text[:SNIPPET].rsplit(" ", 1)[0]
        details[place["id"]] = place_details
    return details


MAX_IMAGE = 1600  # pixels on the long side; bigger photos and scans are shrunk in the published copy
THUMB_SIZE = 720  # pixels on the long side for the small copies used in grids, cards and map popups
THUMB_CACHE = ROOT / ".cache" / "thumbs"  # finished thumbnails are kept here so rebuilds are quick


def make_thumbnails(collections):
    """Write a small copy of every illustration (and collection cover) to dist/images/thumbs/,
    and record it as 'thumb' next to 'src'. Grids and popups use the thumb; the full picture
    is a click away. Without Pillow, or for small pictures, the thumb is just the original."""
    try:
        from PIL import Image, ImageOps
    except ImportError:
        print("Note: Pillow isn't installed, so grids use the full-size images.")
        Image = None

    def thumb_for(src):
        if not src:
            return ""
        if Image is None:
            return src
        relative = Path(src[len("images/"):])  # src is "images/<folder>/<file>"
        source = IMAGES / relative
        cached = THUMB_CACHE / relative.with_suffix(".webp")
        target_rel = "images/thumbs/" + str(relative.with_suffix(".webp"))
        try:
            if not cached.is_file() or cached.stat().st_mtime < source.stat().st_mtime:
                with Image.open(source) as image:
                    if max(image.size) <= THUMB_SIZE:
                        return src  # already small; no point making a copy
                    image = ImageOps.exif_transpose(image)
                    image.thumbnail((THUMB_SIZE, THUMB_SIZE), Image.LANCZOS)
                    cached.parent.mkdir(parents=True, exist_ok=True)
                    image.convert("RGB").save(cached, "WEBP", quality=72, method=6)
            published = DIST / target_rel
            published.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(cached, published)
            return target_rel
        except OSError as error:
            print(f"Note: couldn't make a thumbnail of {source.name}: {error}")
            return src

    made = 0
    for collection in collections:
        collection["cover_thumb"] = thumb_for(collection["cover"])
        made += collection["cover_thumb"] != collection["cover"]
        for item in collection["items"]:
            if item["home"] != collection["id"]:
                continue  # gathered from another collection; the same dict is already done
            item["thumb"] = thumb_for(item["src"])
            made += item["thumb"] != item["src"]
    if made:
        print(f"Thumbnails ready for {made} image(s) (up to {THUMB_SIZE}px, in images/thumbs/).")


def resize_images(folder):
    """Shrink oversized JPEG and PNG images in the published copy (site/images/ is left alone)."""
    try:
        from PIL import Image, ImageOps
    except ImportError:
        print("Note: Pillow isn't installed, so images were published at full size.")
        return
    shrunk = []
    for path in sorted(folder.rglob("*")):
        if path.suffix.lower() not in (".jpg", ".jpeg", ".png") or not path.is_file():
            continue
        try:
            with Image.open(path) as image:
                if max(image.size) <= MAX_IMAGE:
                    continue
                before = path.stat().st_size
                image = ImageOps.exif_transpose(image)  # phone photos store their rotation separately
                image.thumbnail((MAX_IMAGE, MAX_IMAGE), Image.LANCZOS)
                if path.suffix.lower() == ".png":
                    image.save(path, optimize=True)
                else:
                    image.convert("RGB").save(path, quality=80, optimize=True, progressive=True)
                shrunk.append(f"{path.name} ({before // 1024} KB -> {path.stat().st_size // 1024} KB)")
        except OSError as error:
            print(f"Note: couldn't resize {path.name}: {error}")
    if shrunk:
        print(f"Shrank {len(shrunk)} image(s) wider or taller than {MAX_IMAGE}px: " + ", ".join(shrunk))


# Groups of name: words lines in data/site.yml, and the names each group needs. The words
# themselves live only in site.yml, so they are edited in one place.
SITE_WORDS = {
    "citing": ["heading", "citation", "copy_button", "copy_prompt", "reuse", "details_link", "footer",
               "footer_link", "dataset_citation", "dataset_notes", "title", "copied", "about_section"],
    "gallery": ["place_heading", "collection_heading", "hint", "from_book"],
    "minimap": ["big_map_link", "label"],
    "places": ["lede", "map_link", "filter_heading", "sort_label", "sort_name", "sort_guide",
               "sort_region", "sort_status", "sort_note"],
    "list_menus": ["guides_lede", "kind", "all_kinds", "show", "all_books", "on_map", "coming_soon",
                   "book", "signed", "anyone", "shows", "any", "a_place", "no_place", "sort_label",
                   "sort_kind", "sort_year", "sort_title", "sort_author", "sort_page", "sort_place",
                   "guides_count", "pictures_count", "no_match"],
}
SITE_DEFAULTS = {"goatcounter": "", "tagline": "", "intro": "", "marquee": [], "contact_email": "",
                 "url": "", "license": "", "license_url": "",
                 **{name: {key: "" for key in keys} for name, keys in SITE_WORDS.items()}}


def site_words(path, fields, name):
    """A group of name: words lines in site.yml, like gallery:. Each missing line is reported."""
    words = fields.get(name) or {}
    if not isinstance(words, dict):
        problem(path, f"{name} should be a list of name: words lines, like the sample in the file.")
        words = {}
    result = {}
    for key in SITE_WORDS[name]:
        result[key] = plain(words.get(key))
        if not result[key]:
            problem(path, f"'{key}:' is missing under '{name}:'. See the README for a sample.")
    return result


def load_site_settings():
    path = DATA / "site.yml"
    if not path.exists():
        return dict(SITE_DEFAULTS)
    try:
        fields = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
    except yaml.YAMLError:
        problem(path, "this file isn't valid YAML. Check the quotes around the code.")
        return dict(SITE_DEFAULTS)
    code = plain(fields.get("goatcounter")).strip().lower()
    if code.endswith(".goatcounter.com"):
        code = code[: -len(".goatcounter.com")]
    code = code.replace("https://", "").replace("http://", "")
    if code and not ID_PATTERN.match(code):
        problem(path, f"goatcounter should be just the code, like backovertherange (got '{code}').")
        code = ""
    address = plain(fields.get("url"))
    if address and not address.startswith("https://"):
        problem(path, f"url should be the full address, starting with https:// (got '{address}').")
        address = ""
    if plain(fields.get("license_url")) and not plain(fields.get("license")):
        problem(path, "license_url is filled in but license is empty. Name the license, like CC BY 4.0.")
    marquee = fields.get("marquee") or []
    if isinstance(marquee, str):
        marquee = [marquee]
    return {
        "goatcounter": code,
        "tagline": plain(fields.get("tagline")),
        "intro": plain(fields.get("intro")),
        "marquee": [plain(message) for message in marquee if plain(message)],
        "contact_email": plain(fields.get("contact_email")),
        "url": address.rstrip("/") + "/" if address else "",
        "license": plain(fields.get("license")),
        "license_url": plain(fields.get("license_url")),
        **{name: site_words(path, fields, name) for name in SITE_WORDS},
    }


def date_added(path):
    """When this file was first committed (YYYY-MM-DD), or '' if git can't tell."""
    try:
        out = subprocess.run(["git", "log", "--diff-filter=A", "--follow", "--format=%cs", "--", str(path)],
                             cwd=ROOT, capture_output=True, text=True, check=True).stdout.split()
        return out[-1] if out else ""
    except (OSError, subprocess.CalledProcessError):
        return ""


def last_updated():
    """Date of the latest commit, or today if git isn't available."""
    try:
        out = subprocess.run(["git", "log", "-1", "--format=%cs"], cwd=ROOT,
                             capture_output=True, text=True, check=True).stdout.strip()
        if out:
            return out
    except (OSError, subprocess.CalledProcessError):
        pass
    return datetime.date.today().isoformat()


def load_illustrations(guides, places):
    """One file per collection. An item is listed once, in its home file (usually its book's),
    and can be gathered into other collections with also_in: [karst, moran].
    An item can list the names signed on it (signed: [Karst, Moran]) and the firms stamped on it
    (stamped: [A. H. Pugh Printing Co.]). A collection with gathers: {signed: [Karst]} picks up every
    item signed Karst on its own, with no also_in needed."""
    collections = []
    folder = DATA / "illustrations"
    for path in sorted(folder.glob("*.yml")) if folder.exists() else []:
        cid = path.stem
        if not ID_PATTERN.match(cid):
            problem(path, "file name must be lowercase letters, numbers and dashes, e.g. karst.yml.")
            continue
        try:
            raw = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
        except yaml.YAMLError as error:
            mark = getattr(error, "problem_mark", None)
            where = f" (around line {mark.line + 1})" if mark else ""
            problem(path, f"could not be read{where}. Check indentation and quotes.")
            continue
        if not plain(raw.get("title")):
            problem(path, "'title' is missing.")
        # A book's file can name its guide once at the top instead of on every item.
        default_guide = plain(raw.get("guide"))
        if default_guide and default_guide not in guides:
            problem(path, f"guide '{default_guide}' is not in data/guides.yml.")
            default_guide = ""
        gathers = raw.get("gathers") or {}
        if not isinstance(gathers, dict) or set(gathers) - {"signed", "stamped"}:
            problem(path, "'gathers' takes signed: and/or stamped:, e.g. gathers: {signed: [Karst]}.")
            gathers = {}
        if raw.get("artist") is not None:
            problem(path, "'artist:' at the top was replaced by gathers:, e.g. gathers: {signed: [Karst]}.")
        # kind: book (one guide's plates), artist (one engraver's work), archive (a library's holding).
        kind = plain(raw.get("kind")) or ("book" if default_guide else "artist" if gathers else "archive")
        if kind not in COLLECTION_KINDS:
            problem(path, f"'kind' should be one of {', '.join(sorted(COLLECTION_KINDS))}, not '{kind}'.")
            kind = "archive"
        if raw.get("holding") is not None:
            problem(path, "'holding:' was renamed 'source:' (one line on where the pictures come from).")
        # source: one line on where the pictures come from. A book's is filled in from the guide.
        source = plain(raw.get("source"))
        if not source and kind == "book" and default_guide:
            guide = guides[default_guide]
            source = f"{guide['author']}, {guide['short_title']} ({guide['year']})"
        items = []
        for i, item in enumerate(raw.get("items") or [], start=1):
            if not isinstance(item, dict) or not plain(item.get("title")):
                problem(path, f"item #{i} needs at least a 'title:'.")
                continue
            gid, pid = plain(item.get("guide")) or default_guide, plain(item.get("place"))
            if gid and gid not in guides:
                problem(path, f"item '{plain(item.get('title'))}': guide '{gid}' is not in data/guides.yml.")
                gid = ""
            if "artist" in item:
                problem(path, f"item '{plain(item.get('title'))}': use signed: instead of artist:.")
            if pid and pid not in places:
                problem(path, f"item '{plain(item.get('title'))}': place '{pid}' has no file in data/places/.")
                pid = ""
            items.append({
                "title": plain(item.get("title")),
                "src": check_image(path, item.get("file")),
                "guide": gid,
                "page": plain(item.get("page")),
                "place": pid,
                "material": plain(item.get("material")),
                "signed": dedupe(as_list(item.get("signed"))),
                "stamped": as_list(item.get("stamped")),
                "home": cid,
                "also_in": [collection_id for collection_id in as_list(item.get("also_in")) if collection_id != cid],
            })
        collections.append({
            "id": cid,
            "title": plain(raw.get("title")),
            "kind": kind,
            "source": source,
            "guide": default_guide,
            "dates": plain(raw.get("dates")),
            "intro_html": to_html(plain(raw.get("intro"))),
            "cover": check_image(path, raw.get("cover")),
            "items": items,
            "gathers": {role: as_list(gathers.get(role)) for role in ("signed", "stamped") if as_list(gathers.get(role))},
            "_path": path,
        })

    # Gather tagged items into the other collections they name, after that collection's own items.
    by_id = {collection["id"]: collection for collection in collections}
    for collection in collections:
        for item in [item for item in collection["items"] if item["home"] == collection["id"]]:
            for other in item["also_in"]:
                if other not in by_id:
                    problem(collection["_path"], f"item '{item['title']}': also_in '{other}' has no file in data/illustrations/ "
                                        f"(make data/illustrations/{other}.yml, or check the spelling).")
                    continue
                if not any(existing is item for existing in by_id[other]["items"]):
                    by_id[other]["items"].append(item)

    # Collections that gather by name pick up every item signed or stamped with one of their names.
    # "H.H." and "H. H." count as the same name; so do "Karst" and "KARST".
    home_items = [item for collection in collections for item in collection["items"] if item["home"] == collection["id"]]
    for collection in collections:
        for key, names in collection["gathers"].items():
            wanted = {name_key(name) for name in names}
            for item in home_items:
                if any(name_key(name) in wanted for name in item[key]) and not any(existing is item for existing in collection["items"]):
                    collection["items"].append(item)

    # Each name on an item links to the collection that gathers it, when there is one.
    gathered_by = {(key, name_key(name)): collection["id"] for collection in collections for key, names in collection["gathers"].items() for name in names}
    for item in home_items:
        for key in ("signed", "stamped"):
            item[key] = [{"name": name, "collection": gathered_by.get((key, name_key(name)), "")} for name in item[key]]
    for collection in collections:
        del collection["_path"]
    return collections


def name_key(name):
    """A name for matching: lowercase, letters and numbers only."""
    return re.sub(r"[^a-z0-9]", "", name.lower())


def dedupe(names):
    out = []
    for name in names:
        if name_key(name) not in {name_key(kept) for kept in out}:
            out.append(name)
    return out


def guide_list_markdown(guides):
    """The list of guides for {{guides}} on the Learn more page, from data/guides.yml."""
    lines = []
    for guide in sorted(guides.values(), key=lambda guide: (guide["author"].split()[-1:], guide["year"])):
        parts = guide["author"].split()
        name = f"{parts[-1]}, {' '.join(parts[:-1])}" if len(parts) > 1 else guide["author"]
        pub = ", ".join(part for part in (guide["publisher"], guide["year"]) if part)
        lines.append(f"- {name}. [*{guide['short_title']}*](#/guide/{guide['id']}). {pub}.")
    return "\n".join(lines)


def load_pages(site, guides):
    """The About and Learn more pages, with their {{placeholders}} filled in."""
    pages = {}
    for name in ("about", "learn-more"):
        path = CONTENT / f"{name}.md"
        if not path.exists():
            problem(path, "this page's text file is missing.")
            continue
        text = path.read_text(encoding="utf-8").strip()
        text = text.replace("{{contact_email}}", site["contact_email"])
        text = text.replace("{{guides}}", guide_list_markdown(guides))
        if "{{license}}" in without_comments(text) and not site["license"]:
            problem(path, "this page uses {{license}}, but license is empty in data/site.yml. Name the "
                          "license there, or take out the paragraph that offers the data for reuse.")
        text = fill_citing_placeholders(text, site, last_updated())
        for unknown in placeholders_in(without_comments(text)):
            problem(path, f"{unknown} isn't a placeholder the site knows, so it would show as typed. "
                          "Check its spelling against the list at the top of the file.")
        pages[name] = page_html(text)
    section = site["citing"]["about_section"]
    if section and "about" in pages and f'id="{section}"' not in pages["about"]:
        problem(CONTENT / "about.md", f"there's no section for citing: about_section: {section}. Use the link "
                                      "of the About heading that the citation links should open.")
    return pages


def without_comments(text):
    """A page's text without its <!-- --> notes to editors."""
    kept = []
    while "<!--" in text:
        before, _, rest = text.partition("<!--")
        if "-->" not in rest:
            break
        kept.append(before)
        text = rest.partition("-->")[2]
    return "".join(kept) + text


def placeholders_in(text):
    """Each "{{name}}" left in the text, typed as it is. In "{{{name}}}" it finds "{{name}}"."""
    found = []
    for piece in text.split("{{")[1:]:
        name, closed, _ = piece.lstrip("{").partition("}}")
        if closed and "{" not in name and "}" not in name:
            found.append("{{" + name + "}}")
    return found


def fill_citing_placeholders(text, site, version):
    license_md = f"[{site['license']}]({site['license_url']})" if site["license_url"] else site["license"]
    text = text.replace("{{license}}", license_md)
    text = text.replace("{{dataset_citation}}", dataset_citation(site, version))
    for placeholder, address in download_addresses().items():
        text = text.replace("{{" + placeholder + "}}", address)
    return text.replace("{{site_url}}", site["url"]).replace("{{updated}}", version)


def dataset_citation(site, version):
    return site["citing"]["dataset_citation"].replace("{version}", version).replace("{address}", site["url"]).strip()


def download_addresses():
    """File addresses by placeholder name. The words around the links live in about.md."""
    addresses = {"download_json": f"downloads/{DOWNLOAD_NAME}.json"}
    for name in CSV_NAMES:
        addresses[f"download_{name}"] = f"downloads/{DOWNLOAD_NAME}-{name}.csv"
    return addresses


LIST_QUOTE_OR_TABLE_STARTS = ("- ", "* ", "+ ", ">", "|")
CODE_FENCES = ("```", "~~~")
HTML_BLOCK_TAGS = ("table", "div", "p", "ul", "ol", "pre", "blockquote", "figure", "details", "script",
                   "style", "textarea")


def indent_of(line):
    return len(line) - len(line.lstrip(" "))


def is_fence(line):
    """True for "```" or "~~~", indented up to three spaces."""
    return indent_of(line) <= 3 and line.lstrip(" ").startswith(CODE_FENCES)


def is_list_quote_or_table(line):
    """True for "- item", "2. item", "3) item", "> quote", or "| cell |", nested ones too."""
    stripped = line.lstrip()
    if stripped.startswith(LIST_QUOTE_OR_TABLE_STARTS):
        return True
    after_number = stripped.lstrip("0123456789")
    return after_number != stripped and after_number.startswith((". ", ") "))


def is_heading(line):
    """True for "# Title" up to "###### Title", but not "#12" in a sentence."""
    after_hashes = line.lstrip("#")
    hashes = len(line) - len(after_hashes)
    return 1 <= hashes <= 6 and (after_hashes == "" or after_hashes[0].isspace())


def is_html_block(line):
    """True for "<!--" and block tags such as "<table>" or "</PRE>", but not "<sup>"."""
    lowered = line.lower()
    if lowered.startswith("<!--"):
        return True
    if not lowered.startswith("<"):
        return False
    tag = lowered[1:].removeprefix("/")
    return any(starts_with_word(tag, name) for name in HTML_BLOCK_TAGS)


def starts_with_word(text, word):
    """True when text starts with word as a whole word: "p class" and "p>" do, "pre" doesn't."""
    after = text.removeprefix(word)
    if after == text:
        return False
    return after == "" or not (after[0].isalnum() or after[0] == "_")


def is_structured_line(line):
    """A line whose line break means something in Markdown, so it is never joined to the next."""
    if is_list_quote_or_table(line) or is_fence(line) or is_heading(line) or is_html_block(line):
        return True
    return line.startswith(("    ", "\t"))


def is_definition(line):
    """True for "[w]: https://..." or "[^1]: note", but not "[sic]:no space"."""
    if indent_of(line) > 3:
        return False
    stripped = line.lstrip(" ")
    if not stripped.startswith("["):
        return False
    label, closed, rest = stripped[1:].partition("]")
    if not label or not closed or not rest.startswith(":"):
        return False
    after_colon = rest[1:]
    return after_colon == "" or after_colon[0].isspace()


def is_definition_block(lines):
    """Prettier may wrap a long definition onto indented lines below it."""
    if not is_definition(lines[0]):
        return False
    return all(is_definition(line) or line[:1].isspace() for line in lines[1:])


def is_structured_block(lines):
    return any(is_structured_line(line) for line in lines) or is_definition_block(lines)


def join_paragraph(lines):
    """Joins a paragraph's lines with spaces, but keeps a hard break (two spaces or a backslash)."""
    joined = lines[0]
    for previous, line in zip(lines, lines[1:]):
        keeps_break = previous.endswith(("  ", "\\"))
        joined += ("\n" if keeps_break else " ") + line
    return joined


def split_into_blocks(body):
    """The body's blocks of lines. Each blank line between them is a block of its own."""
    blocks, current = [], []
    for line in body.split("\n"):
        if line.strip():
            current.append(line)
            continue
        if current:
            blocks.append(current)
            current = []
        blocks.append([line])
    if current:
        blocks.append(current)
    return blocks


def is_blank(block):
    return not block[0].strip()


def unwrap_lines(body):
    """Joins the wrapped lines of plain paragraphs. Tables, lists, code, and other blocks keep theirs."""
    in_fence = False
    out = []
    for block in split_into_blocks(body):
        if is_blank(block):
            out.append(block[0])
            continue
        if in_fence or is_structured_block(block):
            out.append("\n".join(block))
        else:
            out.append(join_paragraph(block))
        if sum(1 for line in block if is_fence(line)) % 2 == 1:
            in_fence = not in_fence
    return "\n".join(out)


DOWNLOAD_NAME = "back-over-the-range"
CSV_NAMES = ("guides", "places", "entries")


def csv_text(header, rows):
    """Commas, quotes, and line breaks inside a cell are quoted the standard way."""
    buffer = io.StringIO()
    writer = csv.writer(buffer, lineterminator="\n")
    writer.writerow(header)
    writer.writerows(rows)
    return buffer.getvalue()


GUIDE_FIELDS = ["id", "title", "short_title", "author", "year", "first_published", "publisher", "kind",
                "scan_url", "hathitrust_url", "covers"]
PLACE_FIELDS = ["id", "name", "parent", "region", "lat", "lon", "precision", "coords_source", "category",
                "status", "status_summary", "former_names", "tags", "visited", "notes"]
ENTRY_FIELDS = ["place", "guide", "name_in_guide", "page", "section", "summary", "mention", "quote",
                "illustration", "facts"]


def csv_cell(value):
    """Lists become one cell, with items split by semicolons; yes/no for true/false."""
    if isinstance(value, bool):
        return "yes" if value else "no"
    if isinstance(value, list):
        return "; ".join(str(item) for item in value)
    return value


def write_downloads(site, guides, places, version, folder):
    """One JSON and three CSV files, without site-only fields such as colors, HTML, and photos."""
    folder.mkdir(parents=True, exist_ok=True)
    words = site["citing"]
    out_guides = [{field: guide[field] for field in GUIDE_FIELDS} for guide in guides.values()]
    out_places, out_entries = [], []
    for place in places.values():
        out_places.append({field: place[field] for field in PLACE_FIELDS if field != "notes"}
                          | {"notes": place["notes_md"]})
        for entry in place["entries"]:
            out_entries.append({
                "place": place["id"],
                **{field: entry[field] for field in ENTRY_FIELDS if field not in ("place", "quote")},
                "quote": entry["quote_md"],
            })
    about = {
        "url": site["url"],
        "version": version,
        "license": site["license"],
        "license_url": site["license_url"],
        "cite_as": dataset_citation(site, version),
        "notes": words["dataset_notes"],
    }
    full = {"about": about, "guides": out_guides, "places": out_places, "entries": out_entries}
    (folder / f"{DOWNLOAD_NAME}.json").write_text(json.dumps(full, ensure_ascii=False, indent=1), encoding="utf-8")
    tables = ((GUIDE_FIELDS, out_guides), (PLACE_FIELDS, out_places), (ENTRY_FIELDS, out_entries))
    for name, (fields, rows) in zip(CSV_NAMES, tables):
        text = csv_text(fields, ([csv_cell(row[field]) for field in fields] for row in rows))
        # utf-8-sig so Excel shows accented letters correctly
        (folder / f"{DOWNLOAD_NAME}-{name}.csv").write_text(text, encoding="utf-8-sig")


def main():
    check_only = "--check" in sys.argv
    site = load_site_settings()
    guides = load_guides()
    places = load_places()
    n_entries = load_entries(guides, places)
    collections = load_illustrations(guides, places)
    pages = load_pages(site, guides)

    for place in places.values():
        place["entries"].sort(key=lambda entry: (guides[entry["guide"]]["year"], entry["guide"], first_page(entry["page"])))

    if problems:
        print(f"Found {len(problems)} problem(s):\n")
        for problem in problems:
            print("  - " + problem)
        print("\nNothing was published. Fix the above and save again.")
        sys.exit(1)

    unused = [place["id"] for place in places.values() if not place["entries"]]
    mentions = sum(1 for place in places.values() if place["entries"] and all(entry["mention"] for entry in place["entries"]))
    print(f"All good: {len(guides)} guides, {len(places)} places, {n_entries} entries.")
    if unused:
        print(f"Note: {len(unused)} place(s) have no guide entries yet, so the map hides them unless "
              f"'Include places with no guide entries' is ticked: {', '.join(unused)}")
    if mentions:
        print(f"{mentions} place(s) are only mentioned by name (an entry with no quote).")

    if check_only:
        return

    if DIST.exists():
        shutil.rmtree(DIST)
    shutil.copytree(SITE, DIST)
    version = last_updated()
    write_downloads(site, guides, places, version, DIST / "downloads")
    for place in places.values():
        for entry in place["entries"]:
            entry.pop("quote_md", None)
        place.pop("notes_md", None)
    make_thumbnails(collections)
    out = {
        "built": datetime.date.today().isoformat(),
        "updated": version,
        "site": site,
        "guides": list(guides.values()),
        "places": list(places.values()),
        "illustrations": collections,
        "pages": pages,
    }
    # The map only needs names, points and a short snippet, so the long text (the guides'
    # passages and today's notes) goes into one small file per place, fetched when its page opens.
    details = split_out_details(out["places"])
    out["version"] = hashlib.sha1(json.dumps(details, sort_keys=True).encode()).hexdigest()[:10]
    (DIST / "places").mkdir()
    for pid, place_details in details.items():
        place_details["version"] = out["version"]  # the page checks this matches the map data it already has
        (DIST / "places" / f"{pid}.json").write_text(json.dumps(place_details, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    (DIST / "data.json").write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    resize_images(DIST / "images")
    print(f"Built the site into {DIST.relative_to(ROOT)}/")


if __name__ == "__main__":
    main()
