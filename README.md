# Back Over the Range

A map of what old, public-domain travel guides said about places, set beside what those places are
like now. Live at **backovertherange.com** (once the domain is connected; see below).

Every entry is typed in by hand. This repository holds the data as small text files; a script checks
them and builds the map, and GitHub publishes it automatically.

## How the data is organized

```
data/
  site.yml                         tagline, scrolling marquee, gallery and minimap words, contact email, visitor counter
  guides.yml                       one block per guide edition (wood-1889, ingersoll-1885, ...)
  places/colorado/denver-co.md     one file per real place: coordinates, today's status, your notes
                                   (filed by state; multi-state features go in places/regions/)
  entries/wood-1889/02-denver-to-pueblo/denver-co.md
                                   one file per "this guide talks about this place": page + quote
                                   (filed by guide, then by the guide's chapter)
  illustrations/karst.yml          one file per illustration collection
content/
  about.md                         the About page
  learn-more.md                    the Learn more page (bibliography)
site/
  images/                          engravings, your photos, GIFs
  index.html, app.js, style.css    the site itself
templates/
  place.md                         copy these to start a new file
  entry.md
```

A place can have entries from many guides. Denver, for example, can have
`entries/wood-1889/01-missouri-river-to-denver/denver-co.md` and
`entries/ingersoll-1885/denver-co.md`; both show up together on Denver's page. Subfolders are up to
you; the build only cares about the `place:` field and which guide folder a file sits in.

## Editing the site's words

All the text on the site lives in plain files, so you never need to touch the HTML:

- **Tagline, intro line above the map search, marquee, contact email, site address, license:**
  `data/site.yml`.
- **About and Learn more:** `content/about.md` and `content/learn-more.md`. `{{guides}}` on Learn
  more becomes a list of every guide in `data/guides.yml`. `{{license}}`, `{{site_url}}` and
  `{{updated}}` (date of the latest change) are filled in too, for the "Using and citing this data"
  section on About. Markdown; each `## Heading` becomes a section with its own link
  (`#/about/contact` jumps to the Contact section).
- **A guide's page:** `summary`, `kind`, `covers` and `color` in `data/guides.yml`. `color` is that
  guide's map marker color. Places in more than one guide are grey.
- **The words around picture galleries** (on place pages and collection pages): `gallery` in
  `data/site.yml`. `{book}` becomes the book's title, in italics, when every picture in the gallery
  comes from one book; the book is then left out of each caption.

  ```yaml
  gallery:
    place_heading: Illustrations
    collection_heading: The illustrations
    hint: Click or tap a picture to see it larger.
    from_book: From {book}.
  ```

- **The words with the small map on place pages** (in the "today" box): `minimap` in
  `data/site.yml`. `big_map_link` is the link under the map that opens the place on the main map.
  `label` is what screen readers say for the map; `{place}` becomes the place's name.

  ```yaml
  minimap:
    big_map_link: Show on the big map →
    label: Map showing where {place} is
  ```

- **The Places page and the "Sort by" menu** (shared with the map): `places` in `data/site.yml`. In
  `lede`, `{count}` becomes the number of places and `{map}` becomes a link to the map, worded as
  `map_link`. `sort_note` shows when "Order in the guide" needs a book picked first.

  ```yaml
  places:
    lede:
      Every place on the map, {count} so far. The filters and sort here are the same ones {map}
      uses.
    map_link: the map
    filter_heading: Filter places
    sort_label: Sort by
    sort_name: A to Z
    sort_guide: Order in the guide
    sort_region: Region
    sort_status: Today
    sort_note: Pick a book above to put the list in that book's page order.
  ```

- **The Guides page's opening line, and the filter and sort menus** on the Guides page and on each
  illustrations collection: `list_menus` in `data/site.yml`. In `guides_count` and `pictures_count`,
  `{shown}` becomes how many are showing and `{total}` how many there are. Each `sort_<name>` line
  names one choice in a "Sort by" menu. The full list is in the file; for example:

  ```yaml
  list_menus:
    guides_lede:
      The books on the map. Each guide is in the US public domain and links to a full scan.
    sort_label: Sort by
    sort_year: Year
    guides_count: Showing {shown} of {total} books
    pictures_count: Showing {shown} of {total} illustrations
    no_match: Nothing matches. Try another choice.
  ```

- **An illustration collection's intro:** `intro` in `data/illustrations/<collection>.yml`.
- **Colors and fonts:** the variables at the top of `site/style.css`.

## Formatting

[Prettier](https://prettier.io) keeps the HTML, CSS, JavaScript, YAML and Markdown consistently
formatted, and the GitHub check fails if a file isn't. It needs Node; run `npm install` once, then:

```
npm run format        # fix everything
npm run format:check  # only report
```

Long paragraphs, including transcribed quotes, are rewrapped at 100 columns; that only changes where
the lines break in the file, not how the text reads on the site.

## Adding data

**A new guide:** add a block to `data/guides.yml`. Give it a short id like `baedeker-1909`, then
make a folder `data/entries/baedeker-1909/`.

**A guide's cover:** upload a photo of the cover to `site/images/` (shrink it first, see "Image
sizes" below), then add a `cover:` line to that guide's block with the file name:

```
- id: wood-1889
  short_title: Over the Range to the Golden Gate
  ...
  color: "#4B5632"
  cover: wood-1889-cover.jpg
```

It shows at the top of the guide's page, in place of the colored placeholder. Leave the line out and
the placeholder stays. Any shape works; the frame fits the picture. The check fails if the file name
doesn't match a file in `site/images/`.

**A new place:** copy `templates/place.md` to `data/places/<place-id>.md`. The file name is the
place's id. Use lowercase and dashes, and add the state so ids stay unique: `sisson-ca`, `lucin-ut`,
`denver-co`.

- `lat` / `lon`: where possible, use the official point from the USGS
  [Geographic Names Information System (GNIS)](https://edits.nationalmap.gov/apps/gaz-domestic/public/search/names),
  so a big place like "San Francisco" is always the same spot. Search the name, open the result, and
  copy its latitude and longitude in decimal degrees. If the place isn't in GNIS, right-click the
  spot in [OpenStreetMap](https://www.openstreetmap.org) instead and set `precision: approximate` if
  you're unsure. West of Greenwich is negative.
- `region`: the state or province. For a river, trail or range that crosses several, use a list:
  `region: [Montana, North Dakota, South Dakota]`. It then shows under each one in Compare.
- `parent` (optional): for a place inside another, like Golden Gate Park in San Francisco, the id of
  the place it's in: `parent: san-francisco-ca`. It gets its own marker and page, is listed under
  its parent on the Places page and the parent's page, and can have its own entries (the passage
  about just that spot; keep the general intro in the parent's entry). Sub-places can nest. If you
  can't pin one down, leave `lat`/`lon` empty and it uses the parent's point, marked approximate.
- `visited` (optional): if you've been there yourself. Write `yes` when you don't know when, or as
  much of the date as you know: `2018`, `2018-07` or `2018-07-10`. Shown as "Visited", "Visited
  2018", "Visited July 2018" or "Visited July 10, 2018". Leave it blank if you haven't been.
- `coords_source`: where the coordinates came from, e.g. `USGS GNIS 1659136` (the GNIS feature ID)
  or `OpenStreetMap`. Shown on the place page.
- `precision`: `exact`, `approximate` (shown with a dashed outline), or `unknown`.
- `status`: leave it blank until you've looked into the place; the site shows "Not researched yet".
  Then one of `extant`, `thriving`, `transformed`, `renamed`, `absorbed`, `declined`, `ghost-town`,
  `gone`, or `unknown`. `unknown` means you looked and couldn't find out. Use `extant` when the
  place is still there and that's all you know (e.g. Pikes Peak), without saying whether it's
  thriving or changed.
- `status_source` (optional): where the status comes from, e.g. `USGS GNIS: historical`. Shown as
  "Source: …" under the status.
- `category`: `town`, `depot`, `natural-feature`, `building`, `resort`, `mine`, `route`, or `other`.
  Each category has an icon, shown inside the place's map marker, in lists, and on the "Kind of
  place" filter buttons (see [Category icons](#category-icons)).
- `photos` (optional): your own photos. Upload them to `site/images/`, then list them:
  `photos: [{file: tahoe-2018.jpg, caption: "South shore, July 2018"}]`.
- `read_more` (optional): related books or articles, shown as "Read more" on the place's page. One
  per line, in quotes, Markdown allowed:
  ```
  read_more:
    - "Smith, Jane. *A Lake History*. University Press, 1990."
    - "[Article title](https://example.org)"
  ```
  Guides take the same `read_more` list in `data/guides.yml`. Leave it out and the section doesn't
  appear.
- Below the second `---`, write whatever you know about the place today. Markdown works, including
  links to sources.

**A new entry:** copy `templates/entry.md` to `data/entries/<guide-id>/<place-id>.md`, fill in
`page` and the other lines, and paste the guide's words below the second `---`. A blank line starts
a new paragraph; two spaces at the end of a line make a line break.

- **Several passages from one guide** (Denver on p. 11 and again on pp. 17–22): give each its own
  file with the same `place:`, e.g. `denver-co.md` and `denver-co-p17.md`. The place page shows one
  section per guide, with the passages in page order.
- **Places the guide only names** ("…Aspen, Leadville and Gunnison…"): an entry with `guide`,
  `place`, `name_in_guide` and `page` and no quote. The place page says "Mentioned by name only",
  plus your `summary:` if you add a few words of context. Places with no entry at all stay off the
  map unless "Include places with no guide entries yet" is ticked.
- **Transcribing:** word for word, with the book's own spelling and punctuation, and no [sic].
  Rejoin words and numbers the printer split at the end of a line (`$2,000,- 000` → `$2,000,000`); a
  hyphen in the middle of a printed line is the author's and stays.
- **Long passages:** anything over about 90 words shows its first few sentences (about 60 words),
  with a "Read the full passage" button. To choose the opening lines yourself, add
  `excerpt: "The lines to show first."`. The map popup uses `summary`, then `excerpt`, then the
  start of the passage, taking the oldest guide's entry when a place has several.
- **Places only shown in an engraving:** leave the text empty and add
  `illustration: "Cathedral Spires, Garden of the Gods"`, plus `image: cathedral-spires.jpg` once
  the scan is in `site/images/`.
- **Distance lists and other tables:** use a Markdown table (dot leaders become columns):
  ```
  | Distances from Manitou | Miles |
  | --- | ---: |
  | Manitou Grand Caverns | 1 |
  | Ute Pass and Rainbow Falls | 1½ |
  ```
- **Boxed fact panels** (like Pueblo's "Population, 25,000"): list the printed lines under `facts:`,
  one per line, and they show in a box above the passage:
  ```
  facts:
    - "PUEBLO,"
    - "Commercial and Manufacturing City."
    - "Population, 25,000."
  ```

**Image sizes:** shrink scans and photos before uploading (see "Shrinking images" in the Notion
guide: [Squoosh](https://squoosh.app), about 1600px on the long side, JPEG quality about 75). As a
safety net, the build also shrinks any JPEG or PNG bigger than 1600px in the published site; the
copy in `site/images/` is left as it is. The build also makes a small copy (720px) of every
illustration for grids, cards and map popups, so a page of engravings stays quick; clicking one
opens the full picture. Those copies are cached in `.cache/thumbs/` (not committed).

**Filing into folders (optional):** once there are lots of files, you can sort places and entries
into subfolders however you like (by state, by route, by chapter). Folders are only for your own
filing: nothing on the site changes, a place's id is still its file name, and region still comes
from the `region:` line. Links like `parent: denver-co` and an entry's `place: denver-co` keep
working wherever the files sit.

```
data/places/denver-co.md                         fine
data/places/colorado/denver-co.md                also fine
data/places/colorado/front-range/denver-co.md    also fine (any depth)

data/entries/wood-1889/denver-co.md              fine
data/entries/wood-1889/colorado/denver-co.md     also fine
data/entries/wood-1889/chapter-03/denver-co.md   also fine
```

Two rules:

- **The guide's folder comes first** for entries: `data/entries/<guide-id>/...`. Anything below it
  is up to you, but the first folder must be the guide's id.
- **Every place file needs its own name**, even in different folders.
  `places/illinois/springfield.md` and `places/missouri/springfield.md` would clash, so name them
  `springfield-il.md` and `springfield-mo.md`. The check stops with a message naming both files if
  two share a name:

```
data/places/missouri/springfield.md: another place file has the same name: data/places/illinois/springfield.md. Each place file needs its own name, even in different folders. Rename one (e.g. springfield-il.md and springfield-mo.md).
```

To move a file on github.com, open it, click the pencil, and type the folder in front of the name
(`colorado/` then the name); GitHub makes the folder for you. Moving a file keeps its "added" date.

**Illustrations:** each collection is a `.yml` file in `data/illustrations/`. A collection is one of
three kinds: `book` (one guide's plates), `artist` (one engraver's work, from any book) or `archive`
(a library's holding). Each book gets its own file named after the guide id (e.g. `wood-1889.yml`),
and every engraving is listed **once**, in its book's file.

Write the names signed on a plate under `signed:` and the firms stamped on it under `stamped:`, as
many as it has. A collection that names them under `gathers:` (like `karst.yml`) then picks up every
matching engraving from every book on its own. "H.H." and "H. H." match, and so do "Karst" and
"KARST". On the site each name links to the collection that gathers it.

```yaml
# data/illustrations/wood-1889.yml
title: Over the Range to the Golden Gate
kind: book
guide: wood-1889 # every item below is from this book
items:
  - title: Over the Range.
    file: illustrations/wood-1889/000-over-the-range.webp
    page: frontispiece
  - title: Manitou Springs and Pike's Peak.
    file: illustrations/wood-1889/024-manitou-pikes-peak.webp
    page: 24
    place: manitou-springs-co
    stamped: "A. H. Pugh Printing Co., Cincinnati" # quotes, because of the comma
  # an engraving signed by two people would have: signed: [Karst, Moran]
```

```yaml
# data/illustrations/karst.yml
title: The Karst engravings
kind: artist
gathers:
  signed: [Karst] # every engraving signed Karst, from any book
source: Original plates at the Denver Public Library, Western History Collection, WH1337
items: []
```

- `signed:` and `stamped:` take one name (`signed: Karst`) or a list (`signed: [Karst, Moran]`). Put
  a name that has a comma in quotes, or it is read as two names.
- `gathers:` takes `signed:`, `stamped:` or both. A collection for H.H. would be a new file,
  `hh.yml`, with `kind: artist` and `gathers: {signed: [H.H.]}`.
- `also_in: [some-collection]` still works for a hand-picked group that no name ties together. It
  must name an existing file in `data/illustrations/`, or the check fails.
- `kind:` picks the group on the Illustrations page. `source:` is one line on where the pictures
  come from, shown under the title (e.g.
  `Denver Public Library, Western History Collection, WH1337`); a `book` collection fills it in from
  the guide, so leave it out there.
- `place:` is optional. With it, the illustration also shows on that place's page and in its map
  popup (once, however many collections it's in). Without it (a frontispiece, a vignette), it shows
  only on its collections' pages.
- `page:` can be a number (`53`, `xii`) or a word (`frontispiece`, `facing p. 40`), shown as
  written.
- Images can be `.jpg`, `.png` or `.webp`, in `site/images/` or a subfolder of it.
- Clicking a picture opens it large, with the arrows stepping through the others on that page. Each
  one gets its own link, made from its file name
  (`#/illustrations/wood-1889?view=garden-of-the-gods`), so renaming an image file changes its link.
- `cover:` at the top of a collection's file is optional. It shows on the collection's card and,
  small, beside its title. Without it, the card uses the first picture.

You can do all of this on github.com: open a folder, choose **Add file → Create new file**, paste,
and **Commit changes**. Or work in any text editor and push.

### Tips for the lines at the top

- Keep a space after each colon: `page: 112`, not `page:112`.
- If a value contains a colon followed by a space, wrap it in quotes:
  `section: "Chapter IV: The Shasta Route"`.
- Page ranges need quotes too: `page: "15-25"`.
- Lists look like `tags: [water, rail]`.

## The automatic check

Every time you save a change, GitHub runs `scripts/build.py`. If something is off, the run fails
(you'll see a red ✗ next to the commit, and GitHub emails you) and the live site stays as it was.
Click the ✗, then **Details**, to read messages like:

```
data/entries/wood-1889/sisson-ca.md: place 'sisson-ca' has no file. Create data/places/sisson-ca.md (copy templates/place.md).
```

If it passes (green ✓), the site updates in a minute or two.

## Previewing on your own computer (optional)

You need Python 3. Type `python3`, not `python` (on a Mac, `python` can be the old Python 2).

```
python3 -m pip install -r requirements.txt
python3 scripts/serve.py
```

Then open http://localhost:8000. The script builds the site, serves it, and rebuilds whenever you
save a file under `data/`, `content/` or `site/`; reload the browser to see the change
(`npm run dev` does the same). To build once without serving, run `python3 scripts/build.py`, or
`python3 scripts/build.py --check` to check the data without writing anything.

## Publishing: one-time setup

1. In this repository on GitHub: **Settings → Pages → Build and deployment → Source: GitHub
   Actions**. After the next push, the site is live at
   `https://lilianaweimer.github.io/backovertherange/`.
2. Once that works, connect the domain in **Squarespace**: open your Squarespace account,
   **Domains**, click `backovertherange.com`, then **DNS** (DNS Settings).
   - If there is a **Squarespace Defaults** group and you don't use a Squarespace website on this
     domain, delete it; its `@` and `www` records would clash.
   - Under **Custom records**, add:

     | Type  | Host | Data                    |
     | ----- | ---- | ----------------------- |
     | A     | @    | 185.199.108.153         |
     | A     | @    | 185.199.109.153         |
     | A     | @    | 185.199.110.153         |
     | A     | @    | 185.199.111.153         |
     | CNAME | www  | lilianaweimer.github.io |

3. Back on GitHub: **Settings → Pages → Custom domain**, enter `backovertherange.com`, and save.
   When the DNS check passes (minutes to 48 hours), tick **Enforce HTTPS**.
4. Optional but recommended: verify the domain under your GitHub account's **Settings → Pages** so
   nobody else can use it with GitHub Pages.

See GitHub's guide to
[managing a custom domain](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/managing-a-custom-domain-for-your-github-pages-site).

## Visitor counter

The footer shows "You are visitor no. 001234" once a counter code is set, plus a "Last updated" date
that comes from the latest change in this repository.

1. Sign up at [goatcounter.com](https://www.goatcounter.com) (free for personal sites, no cookies)
   and pick a code, e.g. `backovertherange`.
2. In GoatCounter, open Settings and tick **Allow adding visitor counts on your website**.
3. Put the code in `data/site.yml`: `goatcounter: "backovertherange"`.

Leave it empty and the counter stays hidden.

## How the site is built

- `site/` holds the page itself: `index.html`, `style.css`, `app.js`. It is one page; the part after
  `#` picks what to show (`#/place/lake-tahoe-ca`, `#/guide/wood-1889`, `#/compare`, `#/about`). The
  map is [Leaflet](https://leafletjs.com) on OpenStreetMap tiles; no accounts or keys.
- `scripts/build.py` reads `data/`, checks everything, and writes a copy of `site/` to `dist/` with
  the data. `dist/data.json` holds what the map and lists need (names, points, page numbers and a
  short snippet of each passage); the full passages and today's notes go in one small file per
  place, `dist/places/<place-id>.json`, which a place's page loads when it opens. That keeps the map
  quick with thousands of entries. The build also shrinks published images over 1600px. It also
  writes `dist/downloads/`: the same data as one JSON file and three CSV files (guides, places,
  entries), without site-only fields like colors and photos, for others to reuse and cite.
- `.github/workflows/site.yml` runs the build and publishes `dist/` to GitHub Pages.

To add a status or category, add it to the lists at the top of `scripts/build.py`, give a status a
label in `site/app.js` (`STATUS_LABELS`), and give a category an icon (below). Kinds of book need no
setup: write any `kind:` in `data/guides.yml` and the site groups by it.

### Category icons

Each kind of place has an icon: `site/images/categories/<category>.svg`, named exactly like the
category. The site draws the icon in white on the guide's color in map markers, and in the text
color on the filter buttons and in the key, so the file's own colors don't matter. The icons are the
"fill" style of [Phosphor Icons](https://phosphoricons.com) (MIT license, in
`site/images/categories/LICENSE`):

| Category          | File                  | Phosphor icon |
| ----------------- | --------------------- | ------------- |
| `town`            | `town.svg`            | House         |
| `depot`           | `depot.svg`           | Train         |
| `natural-feature` | `natural-feature.svg` | Mountains     |
| `building`        | `building.svg`        | Bank          |
| `resort`          | `resort.svg`          | Bed           |
| `mine`            | `mine.svg`            | Shovel        |
| `route`           | `route.svg`           | Path          |
| `other`           | `other.svg`           | Map Pin       |

To change an icon, find one on phosphoricons.com, set the weight to **Fill**, download the SVG, and
save it over the old file with the category's name. For example, to use "Hammer" for mines:

```
site/images/categories/mine.svg   <- replace this file with hammer-fill.svg, renamed
```

To add a category, add it to `CATEGORIES` in `scripts/build.py` and save its icon the same way:

```
# scripts/build.py
CATEGORIES = {"town", "depot", ..., "other", "bridge"}

# then add the icon
site/images/categories/bridge.svg
```

The map key and the filter buttons list every category that a place uses, A to Z, with "Other" last,
so nothing else needs to change.

### Filters and sorting

The map and the Places page share one set of filters and one "Sort by" menu, so a choice made on one
page still holds on the other. The controls are written once, in `site/index.html` (the
`filter-panel` and `count-row` blocks), and `site/app.js` moves them onto the Places page when it
opens and back beside the map when you leave.

- The "Today" menu lists every status in `STATUS_LABELS` with how many places have it, such as
  "Thriving (12)", so a new status shows up there by itself.
- "Order in the guide" sorts by each place's first page in the book picked under "Book". With no
  book picked it uses the only book in the list, or asks you to pick one when there are several.
- A to Z keeps sub-places indented under their town. When a filter matches a sub-place but not its
  town, the town still shows, faded, so you can see where the sub-place is. Other sorts list
  sub-places on their own, with an "In Pueblo" line.

To add a sort, give it a name in `places` in `data/site.yml` (and its name in the `places` list in
`SITE_WORDS` in `scripts/build.py`), add it to the list of sorts in `setUpFilters()`, and add a
matching branch in `sortPlaces()` in `site/app.js`:

```yaml
# data/site.yml, under places:
sort_category: Kind of place
```

```js
// site/app.js, in setUpFilters()
["name", "guide", "region", "status", "category"].map((sort) => [sort, words[`sort_${sort}`]]),
```

```js
// site/app.js, inside sortPlaces()
} else if (sort === "category") {
  sorted.sort((first, second) => first.category.localeCompare(second.category));
}
```

The Guides page and each illustrations collection have their own, smaller menus, made by
`listControls()` in `site/app.js`. Their choices are kept in the page's address, such as
`#/illustrations/wood-1889?shows=without&sort=title`, so a filtered list can be linked to and the
back button undoes a choice. A menu with only one real choice is left out: a collection with
pictures from one book has no Book menu, and the Signed menu appears once some pictures have
`signed:` names.

- Guides: Kind of book, Show (all books, on the map, coming soon), and Sort by (kind of book, year,
  title, author).
- A collection: Book, Signed, Shows (a place or no place), and Sort by (page, title, place).

To add a menu, put its words in `list_menus` in `data/site.yml` (and its name in the `list_menus`
list in `SITE_WORDS` in `scripts/build.py`), add one entry to the list given to `listControls()`,
then use its choice to filter:

```yaml
# data/site.yml, under list_menus:
stamped: Stamped
```

```js
// site/app.js, in collectionGallery()
{ name: "stamped", label: words.stamped, choices: [["", words.anyone], ...stampers.map((name) => [name, name])] },
```

## License and citing

The data and writing are under CC BY 4.0 (`LICENSE-DATA.md`); the code is under MIT (`LICENSE`).
`CITATION.cff` gives GitHub's "Cite this repository" button. Each place page has a "Cite this page"
box, and the footer links to the downloads.

The site's address and license are in `data/site.yml`, and so are the words for citing, under
`citing:`. The parts in curly brackets are filled in by the site; keep them as they are:

```yaml
url: https://backovertherange.com/ # the full address, starting with https://
license: CC BY 4.0
license_url: https://creativecommons.org/licenses/by/4.0/

citing:
  heading: Cite this page
  title: "“{name}.”" # how a place's name is written in its citation
  citation: "{title} Back Over the Range. Accessed {date}. {address}"
  copy_button: Copy citation
  copied: Copied!
  copy_prompt: "Copy this:" # shown if the browser can't copy on its own
  reuse: Free to reuse under {license} with credit.
  details_link: Downloads and details
  footer: Data {license}
  footer_link: Cite or download
  about_section: using-and-citing-this-data # the About section the links open
  dataset_citation: "Back Over the Range. Dataset, version {version}. {address}"
  dataset_notes: Quotes are transcribed from public-domain guides; ...
```

Every line under `citing:` is needed; the check names any that are missing, and checks that About
has the section named in `about_section`. On About, `{{dataset_citation}}` and the file addresses
`{{download_json}}`, `{{download_guides}}`, `{{download_places}}`, and `{{download_entries}}` are
filled in too, so the project citation and file names are written once, and the words around them
stay yours to change:

```markdown
Download everything as [JSON]({{download_json}}), or as CSV files of the
[guides]({{download_guides}}), [places]({{download_places}}), and [entries]({{download_entries}}).
```

A misspelled placeholder (anything in `{{ }}` that the site doesn't know) is reported by the check
rather than shown as typed. Placeholders inside `<!-- -->` notes are ignored. The check also stops a
`url` that doesn't start with `https://`, and a `license_url` with no `license`. Leave `license`
empty to hide the license line in the footer and the "Free to reuse" line under each citation; the
check then also asks you to take the reuse paragraph (the one with `{{license}}`) out of
`content/about.md`, so About doesn't offer the data under no license.

Each build also writes `dist/downloads/`: the same data as one JSON file and three CSV files
(guides, places, and entries), without site-only fields like colors and photos. Places include their
notes (the text below the second `---`). In the CSV files, a list becomes one cell with items split
by semicolons, and true/false becomes yes/no. Quotes lose the line wrapping of the entry files, so
each paragraph is one line; blank lines between paragraphs, and line breaks made with two trailing
spaces or a backslash, are kept. Tables, lists (nested ones too), quotes, headings, code, link
definitions, and HTML blocks keep their lines exactly as written.

## Finding more guides

US works published in 1930 or earlier are in the public domain. Good places to look:
[Internet Archive](https://archive.org), [HathiTrust](https://www.hathitrust.org), and the
[Library of Congress](https://www.loc.gov). Record the scan's link in `scan_url` in `guides.yml` so
visitors can read the original. For an Internet Archive scan, each passage links straight to its
printed page ("Page 13 scan"). Once every page of a guide has been entered, add `complete: true` to
its block, so Compare says "Not in this guide" instead of "—" for places it doesn't mention.
