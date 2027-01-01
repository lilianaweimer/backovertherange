#!/usr/bin/env python3
"""Check the data files and build the site into dist/.

    python3 scripts/build.py           # check + build into dist/
    python3 scripts/build.py --check   # check only, write nothing
"""

import datetime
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

from paths import CONTENT, DATA, DIST, ROOT, SITE

IMAGES = SITE / "images"

# The README lists what else a new category or status needs.
CATEGORIES = {"town", "depot", "natural-feature", "building", "resort", "mine", "route", "other"}
STATUSES = {"extant", "thriving", "transformed", "renamed", "absorbed", "declined", "ghost-town", "gone", "unknown"}
PRECISIONS = {"exact", "approximate", "unknown"}
COLLECTION_KINDS = {"book", "artist", "archive"}
COLOR_PATTERN = re.compile(r"^#[0-9a-fA-F]{6}$")

ID_PATTERN = re.compile(r"^[a-z0-9]+(-[a-z0-9]+)*$")
FIELDS_AND_TEXT_PATTERN = re.compile(r"^---\s*\n(.*?)\n---\s*\n?(.*)$", re.DOTALL)

problems = []


def problem(path, message):
    problems.append(f"{path.relative_to(ROOT)}: {message}")


def read_markdown_file(path):
    """Return (fields, body) from a file with --- fields --- at the top."""
    text = path.read_text(encoding="utf-8")
    match = FIELDS_AND_TEXT_PATTERN.match(text)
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
        guide_id = plain(guide.get("id"))
        label = guide_id or f"guide #{i}"
        if not ID_PATTERN.match(guide_id):
            problem(path, f"{label}: id must be lowercase letters, numbers and dashes, e.g. wood-1889.")
            continue
        if guide_id in guides:
            problem(path, f"{guide_id}: this id is used twice.")
        for field in ("title", "author", "year"):
            if not plain(guide.get(field)):
                problem(path, f"{guide_id}: '{field}' is missing.")
        kind = plain(guide.get("kind")) or "Other"
        color = plain(guide.get("color"))
        complete = guide.get("complete", False)
        if complete not in (True, False, None, ""):
            problem(path, f"{guide_id}: 'complete' should be true (every page has been entered) or left out.")
            complete = False
        if color and not COLOR_PATTERN.match(color):
            problem(path, f"{guide_id}: color '{color}' should look like #9C2A1F (a # and six letters or numbers).")
            color = ""
        guides[guide_id] = {
            "id": guide_id,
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
            "complete": complete is True,
            "cover": check_image(path, guide.get("cover")),
            "summary_html": to_html(plain(guide.get("summary"))),
            "notes": plain(guide.get("notes")),
            "read_more": read_more(path, guide.get("read_more"), f"{guide_id}: "),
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
        image_path = check_image(path, photo.get("file"))
        if image_path:
            photos.append({"src": image_path, "caption": plain(photo.get("caption"))})
    return photos


def load_places():
    places = {}
    seen = {}
    # Sorted by file name, so moving a file between folders doesn't change the order.
    for path in sorted((DATA / "places").rglob("*.md"), key=lambda file_path: (file_path.name, file_path)):
        place_id = path.stem
        if not ID_PATTERN.match(place_id):
            problem(path, "file name must be lowercase letters, numbers and dashes, e.g. seattle-wa.md.")
            continue
        if place_id in seen:
            problem(path, f"another place file has the same name: {seen[place_id].relative_to(ROOT)}. "
                          "Each place file needs its own name, even in different folders. "
                          "Rename one (e.g. springfield-il.md and springfield-mo.md).")
            continue
        seen[place_id] = path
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
        # "unknown" means researched, but it couldn't be established.
        status = plain(fields.get("status")) or "not-researched"
        if status not in STATUSES | {"not-researched"}:
            problem(path, f"status '{status}' should be one of: {', '.join(sorted(STATUSES))}.")
        places[place_id] = {
            "id": place_id,
            "name": name,
            "parent": parent,
            "region": ", ".join(as_list(fields.get("region"))),
            "regions": as_list(fields.get("region")),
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


PREVIEW_WORDS = 60  # about how much of a long passage shows before it folds
SENTENCE_END = re.compile(r"(?:(?<=[.!?])|(?<=[.!?][\"”’)]))\s+")


def auto_excerpt(body):
    """Whole sentences from the first paragraph, or '' when the passage is short enough to show in full."""
    if len(body.split()) <= PREVIEW_WORDS * 1.5:
        return ""
    first_paragraph = re.split(r"\n\s*\n", body.strip())[0]
    first_paragraph = " ".join(first_paragraph.split())
    shown, words = [], 0
    for sentence in SENTENCE_END.split(first_paragraph):
        word_count = len(sentence.split())
        # Stop before going over, unless that would leave a very short preview.
        if shown and words + word_count > PREVIEW_WORDS and (words >= PREVIEW_WORDS / 2 or words + word_count > PREVIEW_WORDS * 1.5):
            break
        shown.append(sentence)
        words += word_count
    text = " ".join(shown)
    if len(text.split()) > PREVIEW_WORDS * 1.5:  # one very long sentence: cut it mid-way
        text = " ".join(text.split()[:PREVIEW_WORDS]) + "…"
    return text


def first_page(page):
    match = re.match(r"\s*(\d+)", str(page))
    return int(match.group(1)) if match else 0


def load_entries(guides, places):
    count = 0
    entries_folder = DATA / "entries"
    # Sorted by guide folder, then file name, so filing into subfolders doesn't change the order.
    by_guide_then_name = lambda path: (path.relative_to(entries_folder).parts[0], path.name, path)
    for path in sorted(entries_folder.rglob("*.md"), key=by_guide_then_name):
        fields, body = read_markdown_file(path)
        if fields is None:
            continue
        parts = path.relative_to(entries_folder).parts
        folder = parts[0] if len(parts) > 1 else ""
        guide_id = plain(fields.get("guide")) or folder
        place_id = plain(fields.get("place")) or path.stem
        if not guide_id:
            problem(path, "this file should sit in its guide's folder, e.g. data/entries/wood-1889/.")
            continue
        if guide_id not in guides:
            problem(path, f"guide '{guide_id}' is not in data/guides.yml.")
            continue
        if folder != guide_id:
            problem(path, f"this file says guide '{guide_id}' but sits in the folder '{folder or 'entries'}'. "
                          f"Move it into data/entries/{guide_id}/.")
        if place_id not in places:
            problem(path, f"place '{place_id}' has no file. Create data/places/{place_id}.md (copy templates/place.md).")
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
        mention = not body and not illustration and not facts
        excerpt = plain(fields.get("excerpt"))
        quote_html = to_html(body)
        if excerpt:
            excerpt_html = to_html(excerpt)
        else:
            excerpt_html = to_html(auto_excerpt(body)) if body else ""
        places[place_id]["entries"].append({
            "guide": guide_id,
            "name_in_guide": plain(fields.get("name_in_guide")) or places[place_id]["name"],
            "page": plain(fields.get("page")),
            "section": plain(fields.get("section")),
            "summary": plain(fields.get("summary")),
            "excerpt_html": excerpt_html,  # empty: the whole passage is short enough to show
            "quote_html": quote_html,
            "illustration": illustration,
            "image": check_image(path, fields.get("image")) if fields.get("image") else "",
            "facts": [plain(fact) for fact in facts if plain(fact)],
            "added": date_added(path),
            "mention": mention,
        })
        count += 1
    return count


SNIPPET_LENGTH = 200  # characters


def text_of(fragment):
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
            entry["snippet"] = text if len(text) <= SNIPPET_LENGTH else text[:SNIPPET_LENGTH].rsplit(" ", 1)[0]
        details[place["id"]] = place_details
    return details


MAX_IMAGE_SIZE = 1600  # pixels on the long side
THUMBNAIL_SIZE = 720  # pixels on the long side
THUMBNAIL_CACHE = ROOT / ".cache" / "thumbs"


def make_thumbnails(collections):
    """Without Pillow, or for small pictures, the thumb is just the original."""
    try:
        from PIL import Image, ImageOps
    except ImportError:
        print("Note: Pillow isn't installed, so grids use the full-size images.")
        Image = None

    def thumbnail_for(image_path):
        if not image_path:
            return ""
        if Image is None:
            return image_path
        relative = Path(image_path[len("images/"):])
        source = IMAGES / relative
        cached = THUMBNAIL_CACHE / relative.with_suffix(".webp")
        thumbnail_path = "images/thumbs/" + str(relative.with_suffix(".webp"))
        try:
            if not cached.is_file() or cached.stat().st_mtime < source.stat().st_mtime:
                with Image.open(source) as image:
                    if max(image.size) <= THUMBNAIL_SIZE:
                        return image_path
                    image = ImageOps.exif_transpose(image)
                    image.thumbnail((THUMBNAIL_SIZE, THUMBNAIL_SIZE), Image.LANCZOS)
                    cached.parent.mkdir(parents=True, exist_ok=True)
                    image.convert("RGB").save(cached, "WEBP", quality=72, method=6)
            published = DIST / thumbnail_path
            published.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(cached, published)
            return thumbnail_path
        except OSError as error:
            print(f"Note: couldn't make a thumbnail of {source.name}: {error}")
            return image_path

    thumbnail_count = 0
    for collection in collections:
        collection["cover_thumb"] = thumbnail_for(collection["cover"])
        thumbnail_count += collection["cover_thumb"] != collection["cover"]
        for item in collection["items"]:
            if item["home"] != collection["id"]:
                continue  # the same dict is handled in its home collection
            item["thumb"] = thumbnail_for(item["src"])
            thumbnail_count += item["thumb"] != item["src"]
    if thumbnail_count:
        print(f"Thumbnails ready for {thumbnail_count} image(s) (up to {THUMBNAIL_SIZE}px, in images/thumbs/).")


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
                if max(image.size) <= MAX_IMAGE_SIZE:
                    continue
                before = path.stat().st_size
                image = ImageOps.exif_transpose(image)  # phone photos store their rotation separately
                image.thumbnail((MAX_IMAGE_SIZE, MAX_IMAGE_SIZE), Image.LANCZOS)
                if path.suffix.lower() == ".png":
                    image.save(path, optimize=True)
                else:
                    image.convert("RGB").save(path, quality=80, optimize=True, progressive=True)
                shrunk.append(f"{path.name} ({before // 1024} KB -> {path.stat().st_size // 1024} KB)")
        except OSError as error:
            print(f"Note: couldn't resize {path.name}: {error}")
    if shrunk:
        print(f"Shrank {len(shrunk)} image(s) wider or taller than {MAX_IMAGE_SIZE}px: " + ", ".join(shrunk))


# The names each group in data/site.yml needs. The words themselves live only there.
SITE_WORDS = {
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
    marquee = fields.get("marquee") or []
    if isinstance(marquee, str):
        marquee = [marquee]
    return {
        "goatcounter": code,
        "tagline": plain(fields.get("tagline")),
        "intro": plain(fields.get("intro")),
        "marquee": [plain(message) for message in marquee if plain(message)],
        "contact_email": plain(fields.get("contact_email")),
        **{name: site_words(path, fields, name) for name in SITE_WORDS},
    }


def date_added(path):
    """When this file was first committed (YYYY-MM-DD), or '' if git can't tell."""
    try:
        dates = subprocess.run(["git", "log", "--diff-filter=A", "--follow", "--format=%cs", "--", str(path)],
                               cwd=ROOT, capture_output=True, text=True, check=True).stdout.split()
        return dates[-1] if dates else ""
    except (OSError, subprocess.CalledProcessError):
        return ""


def last_updated():
    """Date of the latest commit, or today if git isn't available."""
    try:
        date = subprocess.run(["git", "log", "-1", "--format=%cs"], cwd=ROOT,
                              capture_output=True, text=True, check=True).stdout.strip()
        if date:
            return date
    except (OSError, subprocess.CalledProcessError):
        pass
    return datetime.date.today().isoformat()


def load_illustrations(guides, places):
    """Each item is listed once, in its home file; also_in and gathers add it to other collections."""
    collections = []
    folder = DATA / "illustrations"
    for path in sorted(folder.glob("*.yml")) if folder.exists() else []:
        collection_id = path.stem
        if not ID_PATTERN.match(collection_id):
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
        kind = plain(raw.get("kind")) or ("book" if default_guide else "artist" if gathers else "archive")
        if kind not in COLLECTION_KINDS:
            problem(path, f"'kind' should be one of {', '.join(sorted(COLLECTION_KINDS))}, not '{kind}'.")
            kind = "archive"
        if raw.get("holding") is not None:
            problem(path, "'holding:' was renamed 'source:' (one line on where the pictures come from).")
        source = plain(raw.get("source"))
        if not source and kind == "book" and default_guide:
            guide = guides[default_guide]
            source = f"{guide['author']}, {guide['short_title']} ({guide['year']})"
        items = []
        for i, item in enumerate(raw.get("items") or [], start=1):
            if not isinstance(item, dict) or not plain(item.get("title")):
                problem(path, f"item #{i} needs at least a 'title:'.")
                continue
            guide_id, place_id = plain(item.get("guide")) or default_guide, plain(item.get("place"))
            if guide_id and guide_id not in guides:
                problem(path, f"item '{plain(item.get('title'))}': guide '{guide_id}' is not in data/guides.yml.")
                guide_id = ""
            if "artist" in item:
                problem(path, f"item '{plain(item.get('title'))}': use signed: instead of artist:.")
            if place_id and place_id not in places:
                problem(path, f"item '{plain(item.get('title'))}': place '{place_id}' has no file in data/places/.")
                place_id = ""
            items.append({
                "title": plain(item.get("title")),
                "src": check_image(path, item.get("file")),
                "guide": guide_id,
                "page": plain(item.get("page")),
                "place": place_id,
                "material": plain(item.get("material")),
                "signed": without_repeats(as_list(item.get("signed"))),
                "stamped": as_list(item.get("stamped")),
                "home": collection_id,
                "also_in": [other_id for other_id in as_list(item.get("also_in")) if other_id != collection_id],
            })
        collections.append({
            "id": collection_id,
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

    collections_by_id = {collection["id"]: collection for collection in collections}
    for collection in collections:
        for item in [item for item in collection["items"] if item["home"] == collection["id"]]:
            for other in item["also_in"]:
                if other not in collections_by_id:
                    problem(collection["_path"], f"item '{item['title']}': also_in '{other}' has no file in data/illustrations/ "
                                        f"(make data/illustrations/{other}.yml, or check the spelling).")
                    continue
                if not any(existing is item for existing in collections_by_id[other]["items"]):
                    collections_by_id[other]["items"].append(item)

    home_items = [item for collection in collections for item in collection["items"] if item["home"] == collection["id"]]
    for collection in collections:
        for key, names in collection["gathers"].items():
            wanted = {name_key(name) for name in names}
            for item in home_items:
                if any(name_key(name) in wanted for name in item[key]) and not any(existing is item for existing in collection["items"]):
                    collection["items"].append(item)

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


def without_repeats(names):
    kept_names = []
    for name in names:
        if name_key(name) not in {name_key(kept) for kept in kept_names}:
            kept_names.append(name)
    return kept_names


def guide_list_markdown(guides):
    lines = []
    for guide in sorted(guides.values(), key=lambda guide: (guide["author"].split()[-1:], guide["year"])):
        parts = guide["author"].split()
        name = f"{parts[-1]}, {' '.join(parts[:-1])}" if len(parts) > 1 else guide["author"]
        publication = ", ".join(part for part in (guide["publisher"], guide["year"]) if part)
        lines.append(f"- {name}. [*{guide['short_title']}*](#/guide/{guide['id']}). {publication}.")
    return "\n".join(lines)


def load_pages(site, guides):
    pages = {}
    for name in ("about", "learn-more"):
        path = CONTENT / f"{name}.md"
        if not path.exists():
            problem(path, "this page's text file is missing.")
            continue
        text = path.read_text(encoding="utf-8").strip()
        text = text.replace("{{contact_email}}", site["contact_email"])
        text = text.replace("{{guides}}", guide_list_markdown(guides))
        pages[name] = page_html(text)
    return pages


def main():
    check_only = "--check" in sys.argv
    site = load_site_settings()
    guides = load_guides()
    places = load_places()
    entry_count = load_entries(guides, places)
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
    print(f"All good: {len(guides)} guides, {len(places)} places, {entry_count} entries.")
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
    make_thumbnails(collections)
    site_data = {
        "built": datetime.date.today().isoformat(),
        "updated": last_updated(),
        "site": site,
        "guides": list(guides.values()),
        "places": list(places.values()),
        "illustrations": collections,
        "pages": pages,
    }
    # Long text goes in one small file per place, so the map loads quickly.
    details = split_out_details(site_data["places"])
    site_data["version"] = hashlib.sha1(json.dumps(details, sort_keys=True).encode()).hexdigest()[:10]
    (DIST / "places").mkdir()
    for place_id, place_details in details.items():
        place_details["version"] = site_data["version"]  # the page checks it matches data.json
        (DIST / "places" / f"{place_id}.json").write_text(json.dumps(place_details, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    (DIST / "data.json").write_text(json.dumps(site_data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    resize_images(DIST / "images")
    print(f"Built the site into {DIST.relative_to(ROOT)}/")


if __name__ == "__main__":
    main()
