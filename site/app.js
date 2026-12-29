// Back Over the Range
// Data comes from data.json, which scripts/build.py writes from the files in
// data/ and content/. Each page of the site is a function below that returns
// HTML; the address after the # picks which one (#/place/lake-tahoe-ca).

// ---- Fixed labels and colors ----------------------------------------------

const MULTI_COLOR = "#8C8A84"; // places that appear in more than one guide
const NO_ENTRY_COLOR = "#FFFAEA";
const FALLBACK_COLORS = ["#2F5DA8", "#9C6B1F", "#6B3F8F", "#2C7F86"]; // guides with no color set

const STATUS_LABELS = {
  extant: "Extant",
  thriving: "Thriving",
  transformed: "Transformed",
  renamed: "Renamed",
  absorbed: "Absorbed into another place",
  declined: "Declined",
  "ghost-town": "Ghost town",
  gone: "Gone",
  unknown: "Unknown",
  "not-researched": "Not researched yet",
};

// ---- Small helpers ---------------------------------------------------------

const $ = (id) => document.getElementById(id);
const esc = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char],
  );
const label = (value) =>
  String(value)
    .replace(/-/g, " ")
    .replace(/^\w/, (char) => char.toUpperCase());
// "p. 53", "pp. 53–54", "p. xii"; a word like "frontispiece" or "facing p. 40" is shown as written.
const pageRef = (page) => {
  if (!page) {
    return "";
  }
  const text = String(page);
  if (!/^(\d|[ivxlcdm]+\b)/i.test(text)) {
    return text;
  }
  return (/[-–,]/.test(text) ? "pp. " : "p. ") + text.replace("-", "–");
};
// One <option> of a menu, chosen when its value is the selected one.
const optionTag = (value, text, selected) =>
  `<option value="${esc(value)}"${value === selected ? " selected" : ""}>${esc(text)}</option>`;
const surname = (author) => String(author).trim().split(/\s+/).pop();
const firstNum = (page) => parseInt(String(page), 10) || 0;
const plural = (count, one, many = one + "s") => `${count} ${count === 1 ? one : many}`;
const fmtDate = (iso) => {
  const date = new Date(iso + "T12:00:00");
  return isNaN(date) ? iso : date.toLocaleDateString("en-US");
};
// "yes" -> "", 2018 -> "2018", 2018-07 -> "July 2018", 2018-07-10 -> "July 10, 2018".
const fmtVisited = (visited) => {
  const match = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?$/.exec(String(visited || ""));
  if (!match) {
    return "";
  }
  if (!match[2]) {
    return match[1];
  }
  const date = new Date(+match[1], +match[2] - 1, +(match[3] || 15));
  return date.toLocaleDateString(
    "en-US",
    match[3]
      ? { month: "long", day: "numeric", year: "numeric" }
      : { month: "long", year: "numeric" },
  );
};
const coordText = (place) =>
  `${Math.abs(place.lat).toFixed(2)}° ${place.lat >= 0 ? "N" : "S"}, ${Math.abs(place.lon).toFixed(2)}° ${place.lon >= 0 ? "E" : "W"}`;

let DATA,
  guides = {},
  places = {},
  collections = {};

function kindsInUse() {
  return [...new Set(DATA.guides.map((guide) => guide.kind))].sort((first, second) =>
    first.localeCompare(second),
  );
}
function guideColor(guide) {
  return guide.color || FALLBACK_COLORS[DATA.guides.indexOf(guide) % FALLBACK_COLORS.length];
}
// Sub-places: a place can name another as its 'parent' (Golden Gate Park in San Francisco).
let onMap = new Set(); // markers currently on the map
let kidsByParent; // built once: looking through every place for each place gets slow with thousands
function childrenOf(id) {
  if (!kidsByParent) {
    kidsByParent = {};
    for (const place of DATA.places) {
      if (place.parent) {
        (kidsByParent[place.parent] ||= []).push(place);
      }
    }
    for (const list of Object.values(kidsByParent)) {
      list.sort((first, second) => first.name.localeCompare(second.name));
    }
  }
  return kidsByParent[id] || [];
}
function ancestors(place) {
  const chain = [];
  for (
    let ancestor = places[place.parent];
    ancestor && chain.length < 50;
    ancestor = places[ancestor.parent]
  ) {
    chain.unshift(ancestor);
  }
  return chain;
}
const inParent = (place) =>
  place.parent && places[place.parent] ? `In ${places[place.parent].name}` : "";
function placeGuides(place) {
  return [...new Set(place.entries.map((entry) => entry.guide))];
}
function placeColor(place) {
  const guideIds = placeGuides(place);
  if (!guideIds.length) {
    return NO_ENTRY_COLOR;
  }
  return guideIds.length > 1 ? MULTI_COLOR : guideColor(guides[guideIds[0]]);
}
let illusByPlace;
function illustrationsFor(placeId) {
  if (!illusByPlace) {
    illusByPlace = {};
    for (const collection of DATA.illustrations) {
      for (const item of collection.items) {
        // An item tagged into other collections is listed there too; count it once, from its home file.
        if (item.place && (item.home || collection.id) === collection.id) {
          (illusByPlace[item.place] ||= []).push({ ...item, collection: collection });
        }
      }
    }
  }
  return illusByPlace[placeId] || [];
}
// A place's entries, one group per guide (oldest guide first, then by page).
function byGuide(place) {
  const groups = new Map();
  for (const entry of place.entries) {
    if (!groups.has(entry.guide)) {
      groups.set(entry.guide, []);
    }
    groups.get(entry.guide).push(entry);
  }
  return [...groups].map(([guideId, entries]) => ({ guide: guides[guideId], entries }));
}
// "p. 11", or "pp. 11, 17–22" for several entries in one guide.
function pagesText(entries) {
  const pages = entries.map((entry) => entry.page).filter(Boolean);
  if (!pages.length) {
    return "";
  }
  if (pages.length === 1) {
    return pageRef(pages[0]);
  }
  return "pp. " + pages.map((page) => String(page).replace("-", "–")).join(", ");
}
// The dot between bits of text on one line ("p. 12 · wood engraving").
const SEP = " <span class=sep>·</span> ";
// The parts that aren't empty, joined with dots. Parts are HTML, so escape text first.
function dotted(parts) {
  return parts.filter(Boolean).join(SEP);
}
// A link to a place's page, named.
function placeLink(place) {
  return `<a href="#/place/${esc(place.id)}">${esc(place.name)}</a>`;
}
// A link to a guide's page: its short title in italics.
function guideLink(guide) {
  return `<a href="#/guide/${esc(guide.id)}"><i>${esc(guide.short_title)}</i></a>`;
}
// "Stanley Wood, Over the Range to the Golden Gate (1889)", the title linked.
function guideCitation(guide) {
  return `${esc(guide.author)}, ${guideLink(guide)} (${esc(guide.year)})`;
}
// "Wood, 1889 · pp. 11, 17–22 · Ingersoll, 1885 · p. 4" for lists.
function citeAll(place, sep = SEP) {
  return byGuide(place)
    .map(({ guide, entries }) => {
      const pages = pagesText(entries);
      return `${esc(surname(guide.author))}, ${esc(guide.year)}${pages ? SEP + esc(pages) : ""}`;
    })
    .join(sep);
}
function snippet(entry, max = 110) {
  if (entry.summary) {
    return entry.summary;
  }
  if (!entry.has_text && entry.illustration) {
    return `Illustration: ${entry.illustration}`;
  }
  if (!entry.has_text && entry.facts?.length) {
    return entry.facts.join(" ");
  }
  if (entry.mention) {
    return "Mentioned by name";
  }
  const text = entry.snippet || ""; // the build keeps the first 200 characters of plain text
  return text.length > max ? text.slice(0, max).replace(/\s+\S*$/, "") + "…" : text;
}
function statusBadge(place) {
  return `<span class="status status-${esc(place.status)}">${esc(STATUS_LABELS[place.status] || label(place.status))}</span>`;
}
function visitedBadge(place) {
  return place.visited
    ? `<span class="visited">Visited${fmtVisited(place.visited) ? " " + esc(fmtVisited(place.visited)) : ""}</span>`
    : `<span class="not-visited">Not visited yet</span>`;
}
function dot(color) {
  return `<span class="dot" style="background:${esc(color)}"></span>`;
}
// The icon for a kind of place: site/images/categories/<category>.svg, drawn in the text color.
function categoryIcon(category) {
  return `<span class="category-icon" style="--icon: url('images/categories/${esc(category)}.svg')" aria-hidden="true"></span>`;
}
// A place's badge, on the map and in lists: its guide's color, the icon for its kind of place, and
// a dashed ring when the location is approximate.
function placeBadge(place) {
  const classes = ["place-badge"];
  if (place.precision !== "exact") {
    classes.push("approximate");
  }
  if (!place.entries.length) {
    classes.push("no-entries");
  }
  const kind = esc(label(place.category));
  return `<span class="${classes.join(" ")}" style="background:${esc(placeColor(place))}" role="img" aria-label="${kind}" title="${kind}">${categoryIcon(place.category)}</span>`;
}
// The kinds of place in use, A to Z, with "Other" last.
function categoriesInUse() {
  const categories = [...new Set(DATA.places.map((place) => place.category))];
  return categories.sort((first, second) => {
    if (first === "other" || second === "other") {
      return (first === "other") - (second === "other");
    }
    return first.localeCompare(second);
  });
}
// "signed Karst and Moran", each name linked to the collection that gathers it, if any.
function credits(word, names = []) {
  if (!names.length) {
    return "";
  }
  const linked = names.map((credit) =>
    credit.collection && collections[credit.collection]
      ? `<a href="#/illustrations/${esc(credit.collection)}">${esc(credit.name)}</a>`
      : esc(credit.name),
  );
  const list =
    linked.length < 3
      ? linked.join(" and ")
      : `${linked.slice(0, -1).join(", ")} and ${linked[linked.length - 1]}`;
  return `${word} ${list}`;
}
// The stand-in shown where a picture hasn't been added yet.
function missingImage() {
  return `<div class="img-missing">Image coming soon</div>`;
}
// "p. 12 · wood engraving · signed Karst" for a picture; the large view adds who stamped it.
function pictureFacts(item, withStamps = false) {
  return dotted([
    esc(pageRef(item.page)),
    esc(item.material),
    credits("signed", item.signed),
    withStamps ? credits("stamped", item.stamped) : "",
  ]);
}
// A picture with its caption. The inline picture is the small copy the build makes (item.thumb);
// clicking it opens the full-size one in the large view. showBook is false when the gallery
// already names the one book all its pictures come from.
function figure(item, showBook = true) {
  const guide = guides[item.guide];
  // The book on one line, then page, material and signatures, so a dot never starts a line.
  const bits = [
    guide && showBook ? `<i>${esc(guide.short_title)}</i>` : "",
    pictureFacts(item),
  ].filter(Boolean);
  // Name the place it shows, unless this is that place's own page.
  const where =
    item.place && places[item.place] && item.place !== currentPlace
      ? `<br>${placeLink(places[item.place])}`
      : "";
  return `<figure class="illus">
    ${item.src ? zoomable(item) : missingImage()}
    <figcaption><strong>${esc(item.title)}</strong>${bits.map((line) => "<br>" + line).join("")}${where}</figcaption>
  </figure>`;
}

// A grid of pictures, each opening the large view; used on place pages and collection pages.
// When every picture comes from one book, the book is named once above the grid instead of
// under each picture.
// Its words come from gallery: in data/site.yml.
function gallery(items) {
  const words = DATA.site.gallery;
  const bookIds = new Set(items.map((item) => item.guide));
  const oneBook = bookIds.size === 1 ? guides[items[0].guide] : null;
  const from = oneBook
    ? esc(words.from_book).replace("{book}", `<i>${esc(oneBook.short_title)}</i>`) + " "
    : "";
  return `<p class="meta">${from}${esc(words.hint)}</p>
    <div class="illus-grid">${items.map((item) => figure(item, !oneBook)).join("")}</div>`;
}

// ---- Large view of an illustration --------------------------------------------------
// Click a picture on a page to see it large. Each one gets its own link (…?view=<file name>),
// and the arrows step through the pictures on that page.

let zoomList = []; // the pictures on the page now showing, in order
let currentPlace = ""; // the place whose page is showing, if any
// The picture as a button that opens the large view. 'item' needs src and title; guide, page,
// material, signatures, stamps and place are shown when there.
function zoomable(item) {
  let index = zoomList.findIndex((shown) => shown.src === item.src);
  if (index < 0) {
    const base = item.src
      .split("/")
      .pop()
      .replace(/\.[^.]+$/, "");
    let key = base;
    for (let number = 2; zoomList.some((shown) => shown.key === key); number++) {
      key = `${base}-${number}`;
    }
    index = zoomList.push({ ...item, key }) - 1;
  }
  return `<button type="button" class="zoom" data-zoom="${index}" aria-label="${esc(item.title)}: see it larger"><img src="${esc(item.thumb || item.src)}" alt="${esc(item.title)}" loading="lazy"></button>`;
}

let zoomAt = -1,
  zoomPushed = false, // true when opening it added a step to the browser's history
  zoomBackTo = null;
const zoomDialog = () => $("lightbox");

// The address of this page with ?view= set to 'key' (or removed when key is empty).
function hashWith(key) {
  const [path, query = ""] = location.hash.replace(/^#/, "").split("?");
  const params = new URLSearchParams(query);
  if (key) {
    params.set("view", key);
  } else {
    params.delete("view");
  }
  const queryString = params.toString();
  return "#" + (path || "/") + (queryString ? "?" + queryString : "");
}

function fillZoom(index) {
  const item = zoomList[index];
  const guide = guides[item.guide];
  const place = item.place && places[item.place];
  zoomAt = index;
  const img = $("lb-img");
  img.classList.add("loading");
  img.onload = img.onerror = () => img.classList.remove("loading");
  img.alt = item.title;
  img.src = item.src;
  $("lb-title").textContent = item.title;
  $("lb-meta").innerHTML = [guide ? guideCitation(guide) : "", pictureFacts(item, true)]
    .filter(Boolean)
    .join("<br>");
  $("lb-actions").innerHTML = place
    ? `${item.place !== currentPlace ? `<a class="btn" href="#/place/${esc(item.place)}">See this place: ${esc(place.name)}</a>` : ""}
       <a class="btn" href="#/?place=${esc(item.place)}">Show on map</a>`
    : "";
  const several = zoomList.length > 1;
  $("lb-count").textContent = several ? `${index + 1} of ${zoomList.length}` : "";
  $("lb-prev").hidden = $("lb-next").hidden = !several;
  // Fetch the neighbours now so stepping to them is instant.
  for (const step of [-1, 1]) {
    if (several) {
      new Image().src = zoomList[(index + step + zoomList.length) % zoomList.length].src;
    }
  }
}

// Open the large view at the picture named 'key', or close it when there's none.
function showZoom(key) {
  const dialog = zoomDialog();
  const index = key ? zoomList.findIndex((shown) => shown.key === key) : -1;
  if (index < 0) {
    zoomPushed = false;
    if (dialog.open) {
      dialog.close();
    }
    return;
  }
  fillZoom(index);
  if (!dialog.open) {
    zoomBackTo = document.activeElement;
    document.body.classList.add("lb-open");
    dialog.showModal();
    $("lb-close").focus();
  }
}

function openZoom(index) {
  history.pushState(null, "", hashWith(zoomList[index].key));
  zoomPushed = true;
  showZoom(zoomList[index].key);
}

function closeZoom() {
  if (zoomPushed) {
    history.back(); // the page's address without ?view=; the router then closes it
    return;
  }
  history.replaceState(null, "", hashWith(""));
  showZoom("");
}

function stepZoom(step) {
  if (zoomList.length < 2) {
    return;
  }
  const index = (zoomAt + step + zoomList.length) % zoomList.length;
  history.replaceState(null, "", hashWith(zoomList[index].key));
  fillZoom(index);
}

function setUpZoom() {
  document.body.insertAdjacentHTML(
    "beforeend",
    `<dialog id="lightbox" class="lightbox" aria-labelledby="lb-title">
      <button type="button" id="lb-close" class="btn lb-close" aria-label="Close">✕ <span class="lb-close-word">Close</span></button>
      <p id="lb-count" class="lb-count" aria-live="polite"></p>
      <div class="lb-stage"><img id="lb-img" alt=""></div>
      <button type="button" id="lb-prev" class="btn lb-arrow lb-prev" aria-label="Previous illustration">‹</button>
      <button type="button" id="lb-next" class="btn lb-arrow lb-next" aria-label="Next illustration">›</button>
      <div class="lb-caption">
        <p class="lb-text"><strong id="lb-title"></strong><br><span id="lb-meta"></span></p>
        <p id="lb-actions" class="buttons"></p>
      </div>
    </dialog>`,
  );
  const dialog = zoomDialog();
  $("lb-close").addEventListener("click", closeZoom);
  $("lb-prev").addEventListener("click", () => stepZoom(-1));
  $("lb-next").addEventListener("click", () => stepZoom(1));
  // Esc
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    closeZoom();
  });
  // A click on the dimmed area around the picture closes it.
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog || event.target.classList.contains("lb-stage")) {
      closeZoom();
    }
  });
  dialog.addEventListener("keydown", (event) => {
    if (event.key === "Tab") {
      // Keep the keyboard inside the large view until it's closed.
      const stops = [...dialog.querySelectorAll("button, a[href]")].filter(
        (stop) => !stop.hidden && stop.offsetParent,
      );
      const first = stops[0],
        last = stops[stops.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        last.focus();
        event.preventDefault();
      } else if (!event.shiftKey && document.activeElement === last) {
        first.focus();
        event.preventDefault();
      }
      return;
    }
    if (event.altKey || event.ctrlKey || event.metaKey) {
      return;
    }
    if (event.key === "ArrowLeft") {
      stepZoom(-1);
    } else if (event.key === "ArrowRight") {
      stepZoom(1);
    } else {
      return;
    }
    event.preventDefault();
  });
  // Swipe left or right on a phone.
  let touch = null;
  dialog.addEventListener(
    "touchstart",
    (event) => (touch = event.touches.length === 1 ? event.touches[0] : null),
    { passive: true },
  );
  dialog.addEventListener("touchend", (event) => {
    const endTouch = event.changedTouches[0];
    if (!touch || !endTouch) {
      return;
    }
    const dx = endTouch.clientX - touch.clientX,
      dy = endTouch.clientY - touch.clientY;
    touch = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > 1.5 * Math.abs(dy)) {
      stepZoom(dx < 0 ? 1 : -1);
    }
  });
  dialog.addEventListener("close", () => {
    document.body.classList.remove("lb-open");
    $("lb-img").removeAttribute("src");
    // Back to the picture that was open last, if it's still on the page.
    const btn = document.querySelector(`[data-zoom="${zoomAt}"]`) || zoomBackTo;
    if (btn && document.contains(btn)) {
      btn.focus({ preventScroll: false });
    }
    zoomAt = -1;
  });
}

const underConstruction = (what = "") =>
  `<p class="uc-line"><img src="images/under-construction.gif" alt="Under construction" width="600" height="32">${what ? "<br>" + esc(what) : ""}</p>`;
// A place gets a NEW! badge when one of its passages was added in the last 30 days.
// A new place file on its own, or a name-only mention, doesn't count.
const NEW_DAYS = 30;
const hasPassage = (entry) => entry.has_text || !!entry.illustration || entry.facts.length > 0;
const isNew = (place) =>
  place.entries.some(
    (entry) =>
      hasPassage(entry) &&
      entry.added &&
      (Date.now() - new Date(entry.added + "T12:00:00")) / 864e5 <= NEW_DAYS,
  );

// A guide with no entries yet is shown as coming soon.
const guideStarted = (guideId) =>
  DATA.places.some((place) => place.entries.some((entry) => entry.guide === guideId));
// How far a guide has been entered: "pp. 9–29", "Complete" or "Not started yet".
function coverage(guide) {
  if (guide.complete) {
    return "Complete";
  }
  const nums = DATA.places.flatMap((place) =>
    place.entries
      .filter((entry) => entry.guide === guide.id)
      .flatMap((entry) => (String(entry.page).match(/\d+/g) || []).map(Number)),
  );
  if (!nums.length) {
    return guideStarted(guide.id) ? "Started" : "Not started yet";
  }
  const lowest = Math.min(...nums),
    highest = Math.max(...nums);
  return lowest === highest ? `p. ${lowest}` : `pp. ${lowest}–${highest}`;
}
// A link to the scan, opened at the passage's page when the page is a plain number.
function scanLink(guide, page) {
  if (!guide.scan_url) {
    return "";
  }
  const pageNumber = /^\s*\d+/.test(String(page)) ? firstNum(page) : 0;
  const isArchive = /archive\.org\/details\//.test(guide.scan_url);
  const url =
    pageNumber && isArchive
      ? `${guide.scan_url.replace(/\/?$/, "/")}page/${pageNumber}/`
      : guide.scan_url;
  const text = pageNumber && isArchive ? `Page ${pageNumber} scan ↗` : "Open book scan ↗";
  return `<a href="${esc(url)}" target="_blank" rel="noopener">${text}</a>`;
}
const newBadge = (place) =>
  isNew(place) ? ' <img class="new" src="images/new.gif" alt="New" width="31" height="12">' : "";

// ---- The map ----------------------------------------------------------------

const MARKER_SIZE = 28; // pixels; keep in step with .place-marker in style.css
let map = null,
  cluster = null,
  markers = {},
  mapFitted = false;

// A place's map marker: its badge, the same on the big map and the small one on its page.
function markerIcon(place, extraClass = "") {
  return L.divIcon({
    className: ["place-marker", extraClass].filter(Boolean).join(" "),
    html: placeBadge(place),
    iconSize: [MARKER_SIZE, MARKER_SIZE],
    popupAnchor: [0, -MARKER_SIZE / 2],
    tooltipAnchor: [MARKER_SIZE / 2, 0],
  });
}

// The OpenStreetMap background, shared by the big map and the small one.
function tileLayer() {
  return L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 18,
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  });
}

function setUpMap() {
  if (typeof L === "undefined") {
    $("map").innerHTML =
      `<p class="map-error">The map couldn’t load. Check your connection and refresh.</p>`;
    return;
  }
  map = L.map("map").setView([41, -112], 5);
  tileLayer().addTo(map);
  cluster = L.markerClusterGroup
    ? L.markerClusterGroup({
        showCoverageOnHover: false,
        maxClusterRadius: 36,
        chunkedLoading: true,
      })
    : L.layerGroup();
  map.addLayer(cluster);
  for (const place of DATA.places) {
    const marker = L.marker([place.lat, place.lon], { icon: markerIcon(place) });
    marker.bindTooltip(esc(place.name));
    marker.bindPopup(() => popupHtml(place), { maxWidth: 280, minWidth: 220 });
    markers[place.id] = marker;
  }
}

function popupHtml(place) {
  const entry = place.entries.find(hasPassage) || place.entries[0];
  const illustration =
    illustrationsFor(place.id).find((item) => item.src) ||
    (entry && entry.image ? { src: entry.image, title: entry.illustration || place.name } : null);
  const otherGuideCount = byGuide(place).length - 1;
  return `<div class="popup">
    ${illustration ? `<figure><img src="${esc(illustration.thumb || illustration.src)}" alt="${esc(illustration.title)}"><figcaption>${esc(illustration.title)}${illustration.signed?.length ? ", " + credits("signed", illustration.signed) : ""}</figcaption></figure>` : ""}
    <span class="popup-kind">${placeBadge(place)}${esc(label(place.category))}</span>
    <strong class="popup-name">${esc(place.name)}</strong>
    ${place.parent ? `<span class="popup-cite">${esc(inParent(place))}</span>` : ""}
    ${
      entry
        ? `<span class="popup-cite">${esc(guides[entry.guide].short_title)}, ${esc(guides[entry.guide].year)}${entry.page ? SEP + esc(pageRef(entry.page)) : ""}</span>
      ${entry.mention && !entry.summary ? `<span class="popup-cite">Mentioned by name</span>` : `<q>${esc(snippet(entry))}</q>`}`
        : `<span class="popup-cite">No guide entries yet</span>`
    }
    ${otherGuideCount > 0 ? `<span class="popup-cite">+ ${plural(otherGuideCount, "more guide")}</span>` : ""}
    <a href="#/place/${esc(place.id)}">Read the entry and today’s notes →</a>
  </div>`;
}

const KEY_OPEN_MAX = 4; // books
function renderKey() {
  const used = DATA.guides.filter((book) =>
    DATA.places.some(
      (place) => placeGuides(place).length === 1 && placeGuides(place)[0] === book.id,
    ),
  );
  const shown = used.length ? used : DATA.guides;
  // The key folds up so a long list of books doesn't cover the map. It starts open while it's short.
  const open = shown.length <= KEY_OPEN_MAX && window.innerWidth >= 760;
  $("key").innerHTML = `<details${open ? " open" : ""}>
    <summary>Key${shown.length > 1 ? ` <span class="key-count">${plural(shown.length, "book")}</span>` : ""}</summary>
    <div class="key-items">
      ${shown.map((book) => `<span>${dot(guideColor(book))}<em>${esc(book.short_title)}</em></span>`).join("")}
      <span>${dot(MULTI_COLOR)}In multiple guides</span>
      <span><span class="dot dashed"></span>Approximate location</span>
      <strong class="key-heading">Kinds of place</strong>
      ${categoriesInUse()
        .map((category) => `<span>${categoryIcon(category)}${esc(label(category))}</span>`)
        .join("")}
    </div>
  </details>`;
}

// ---- Map filters --------------------------------------------------------------

function fillSelect(id, pairs) {
  const select = $(id);
  for (const [value, text] of pairs) {
    select.add(new Option(text, value));
  }
}

// The filters shared by the map and the Places list, by the ids in index.html.
const FILTER_MENUS = ["f-kind", "f-guide", "f-status", "f-tag", "f-era"];
const FILTER_CHECKS = ["f-illus", "f-visited", "f-empty"];
// The ones folded away under "More filters".
const FOLDED_FILTERS = ["f-tag", "f-era", ...FILTER_CHECKS];

// How many of these filters are in use: a menu with a choice, or a ticked box.
function filtersInUse(ids) {
  return ids.filter((id) => (FILTER_CHECKS.includes(id) ? $(id).checked : $(id).value)).length;
}

// Kinds of place picked with the buttons; none picked shows every kind.
const chosenCategories = new Set();
function setUpCategoryButtons() {
  const holder = $("f-category");
  holder.innerHTML = categoriesInUse()
    .map(
      (category) =>
        `<button type="button" class="category-button" data-category="${esc(category)}" aria-pressed="false">${categoryIcon(category)}${esc(label(category))}</button>`,
    )
    .join("");
  holder.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-category]");
    if (!button) {
      return;
    }
    const category = button.dataset.category;
    if (chosenCategories.has(category)) {
      chosenCategories.delete(category);
    } else {
      chosenCategories.add(category);
    }
    button.setAttribute("aria-pressed", String(chosenCategories.has(category)));
    applyFilters();
  });
}
function clearCategoryButtons() {
  chosenCategories.clear();
  for (const button of $("f-category").querySelectorAll("button")) {
    button.setAttribute("aria-pressed", "false");
  }
}

function setUpFilters() {
  setUpCategoryButtons();
  // Books and kinds with nothing entered yet are listed, greyed out, as coming soon.
  const kindStarted = (kind) =>
    DATA.guides.some((guide) => guide.kind === kind && guideStarted(guide.id));
  fillSelect(
    "f-kind",
    kindsInUse().map((kind) => [kind, kindStarted(kind) ? kind : `${kind} (coming soon)`]),
  );
  fillSelect(
    "f-guide",
    DATA.guides.map((guide) => [
      guide.id,
      `${guide.short_title} (${guide.year})${guideStarted(guide.id) ? "" : " (coming soon)"}`,
    ]),
  );
  for (const select of [$("f-kind"), $("f-guide")]) {
    for (const option of select.options) {
      if (option.text.endsWith("(coming soon)")) {
        option.disabled = true;
      }
    }
  }
  // Search hints: three real places with a passage, picked at random each visit.
  const towns = DATA.places.filter(
    (place) => place.category === "town" && place.entries.some(hasPassage),
  );
  const hints = [];
  while (towns.length && hints.length < 3) {
    hints.push(towns.splice(Math.floor(Math.random() * towns.length), 1)[0].name);
  }
  if (hints.length) {
    $("search").placeholder = hints.join(", ") + "…";
  }
  // "Thriving (12)": each status with how many places have it.
  fillSelect(
    "f-status",
    Object.entries(STATUS_LABELS).map(([status, text]) => [
      status,
      `${text} (${DATA.places.filter((place) => place.status === status).length})`,
    ]),
  );
  fillSelect(
    "f-tag",
    [...new Set(DATA.places.flatMap((place) => place.tags))].sort().map((tag) => [tag, label(tag)]),
  );
  const decades = [
    ...new Set(DATA.guides.map((guide) => Math.floor(+guide.year / 10) * 10).filter(Boolean)),
  ].sort();
  fillSelect(
    "f-era",
    decades.map((decade) => [String(decade), `${decade}s`]),
  );
  // Typing waits for a short pause before redrawing, so long lists don't lag behind the keys.
  let typing;
  $("search").addEventListener("input", () => {
    clearTimeout(typing);
    typing = setTimeout(applyFilters, 150);
  });
  // The sort menu's words come from data/site.yml.
  const words = DATA.site.places;
  $("sort-label").textContent = words.sort_label;
  $("sort-note").textContent = words.sort_note;
  fillSelect(
    "sort",
    ["name", "guide", "region", "status"].map((sort) => [sort, words[`sort_${sort}`]]),
  );
  for (const id of [...FILTER_MENUS, ...FILTER_CHECKS, "sort"]) {
    $(id).addEventListener("input", applyFilters);
  }
  $("clear").addEventListener("click", () => {
    clearFilters();
    applyFilters();
  });
  $("list").addEventListener("click", (event) => {
    const button = event.target.closest("button[data-id]");
    if (button) {
      showOnMap(button.dataset.id);
    }
  });
}

// Clear every filter. The sort stays as it is.
function clearFilters() {
  $("search").value = "";
  for (const id of FILTER_MENUS) {
    $(id).value = "";
  }
  for (const id of FILTER_CHECKS) {
    $(id).checked = false;
  }
  clearCategoryButtons();
}

function matches(place) {
  const query = $("search").value.trim().toLowerCase();
  const kind = $("f-kind").value;
  const guide = $("f-guide").value;
  const status = $("f-status").value;
  const tag = $("f-tag").value;
  const era = $("f-era").value;
  const placeGuideList = place.entries.map((entry) => guides[entry.guide]);
  if (kind && !placeGuideList.some((book) => book.kind === kind)) {
    return false;
  }
  if (guide && !placeGuideList.some((book) => book.id === guide)) {
    return false;
  }
  if (era && !placeGuideList.some((book) => Math.floor(+book.year / 10) * 10 === +era)) {
    return false;
  }
  if (status && place.status !== status) {
    return false;
  }
  if (chosenCategories.size && !chosenCategories.has(place.category)) {
    return false;
  }
  if (tag && !place.tags.includes(tag)) {
    return false;
  }
  const hasIllustration =
    illustrationsFor(place.id).length ||
    place.entries.some((entry) => entry.illustration || entry.image);
  if ($("f-illus").checked && !hasIllustration) {
    return false;
  }
  if ($("f-visited").checked && !place.visited) {
    return false;
  }
  // Places with no guide entries yet stay off the map unless asked for.
  if (!place.entries.length && !$("f-empty").checked) {
    return false;
  }
  if (query) {
    const names = [
      place.name,
      place.region,
      ...place.former_names,
      ...place.entries.map((entry) => entry.name_in_guide),
      ...ancestors(place).map((ancestor) => ancestor.name),
    ];
    if (!names.join(" ").toLowerCase().includes(query)) {
      return false;
    }
  }
  return true;
}

function applyFilters() {
  const shown = sortPlaces(DATA.places.filter(matches));
  if (cluster) {
    // Only touch the markers that change, and in bulk: redrawing thousands one by one is slow.
    const want = new Set(shown.map((place) => markers[place.id]));
    const drop = [...onMap].filter((marker) => !want.has(marker));
    const add = [...want].filter((marker) => !onMap.has(marker));
    if (cluster.removeLayers) {
      cluster.removeLayers(drop);
      cluster.addLayers(add);
    } else {
      drop.forEach((marker) => cluster.removeLayer(marker));
      add.forEach((marker) => cluster.addLayer(marker));
    }
    onMap = want;
  }
  // Say how many of the folded-away filters are in use, so a hidden filter is never a surprise.
  $("more-count").textContent = onCount(filtersInUse(FOLDED_FILTERS));
  const bookCount = new Set(shown.flatMap(placeGuides)).size;
  // "42 places with passages · 16 mentioned by name · 1 book"
  const withPassage = shown.filter((place) => place.entries.some(hasPassage)).length;
  const named = shown.filter(
    (place) => place.entries.length && !place.entries.some(hasPassage),
  ).length;
  const none = shown.filter((place) => !place.entries.length).length;
  $("count").innerHTML = dotted([
    named || none ? `${withPassage} with passages` : plural(withPassage, "place"),
    named ? `${named} mentioned by name` : "",
    none ? `${none} with no entries yet` : "",
    plural(bookCount, "book"),
  ]);
  $("list").innerHTML =
    shown
      .map(
        (place) => `<li><button type="button" data-id="${esc(place.id)}">
      <span class="name">${placeBadge(place)}${esc(place.name)}${newBadge(place)}</span>
      ${place.parent ? `<span class="meta">${esc(inParent(place))}</span>` : ""}
      <span class="meta">${place.entries.length ? citeAll(place) : "No guide entries yet"}</span>
    </button></li>`,
      )
      .join("") || `<li class="empty">${NO_MATCH}</li>`;
  if ($("places-table")) {
    showPlacesRows(shown);
  }
}

const NO_MATCH = "No places match. Try clearing a filter.";
// "(2 on)" beside a folded set of filters, so a hidden filter is never a surprise.
function onCount(count) {
  return count ? `(${count} on)` : "";
}

// ---- Sorting the places ----------------------------------------------------------

const byName = (first, second) => first.name.localeCompare(second.name);
// The book whose pages "Order in the guide" follows: the one picked, or the only one listed.
function sortingBook(shown) {
  if ($("f-guide").value) {
    return $("f-guide").value;
  }
  const books = new Set(shown.flatMap(placeGuides));
  return books.size === 1 ? [...books][0] : "";
}
// The first page a place is on in a book (places not in it go last).
function firstPageIn(place, book) {
  const pages = place.entries
    .filter((entry) => entry.guide === book)
    .map((entry) => firstNum(entry.page));
  return pages.length ? Math.min(...pages) : Number.MAX_SAFE_INTEGER;
}
const STATUS_ORDER = Object.keys(STATUS_LABELS);
// Puts the places in the order picked under "Sort by", A to Z within each group.
function sortPlaces(shown) {
  const sort = $("sort").value;
  const sorted = [...shown].sort(byName);
  const book = sortingBook(shown);
  $("sort-note").hidden = sort !== "guide" || Boolean(book);
  if (sort === "guide" && book) {
    sorted.sort((first, second) => firstPageIn(first, book) - firstPageIn(second, book));
  } else if (sort === "region") {
    sorted.sort((first, second) => (first.region || "").localeCompare(second.region || ""));
  } else if (sort === "status") {
    sorted.sort(
      (first, second) => STATUS_ORDER.indexOf(first.status) - STATUS_ORDER.indexOf(second.status),
    );
  }
  return sorted;
}

// ---- Moving the shared filters ----------------------------------------------------

// The map and the Places list share one set of filters, so a choice made on one page holds on
// the other. These put the panel on the Places page, or back beside the map.
function moveFiltersTo(panelHolder, countHolder) {
  panelHolder.append($("filter-panel"));
  countHolder.append($("count-row"));
}
function moveFiltersHome() {
  $("list").before($("filter-panel"), $("count-row"));
}

function showOnMap(id) {
  const marker = markers[id];
  if (!marker || !map) {
    return;
  }
  if (location.hash.replace(/\?.*/, "") !== "#/") {
    location.hash = "#/?place=" + id;
    return;
  }
  const open = () => {
    map.setView(marker.getLatLng(), Math.max(map.getZoom(), 8));
    marker.openPopup();
  };
  if (cluster.zoomToShowLayer && cluster.hasLayer(marker)) {
    cluster.zoomToShowLayer(marker, open);
  } else {
    open();
  }
  if (window.innerWidth < 760) {
    $("map").scrollIntoView({ behavior: "smooth", block: "start" });
  }
}

function showMap(params) {
  moveFiltersHome();
  $("map-page").hidden = false;
  $("page").innerHTML = "";
  if (!map) {
    return;
  }
  map.invalidateSize();
  if (params.get("guide") && guides[params.get("guide")]) {
    const showEmpty = $("f-empty").checked;
    clearFilters();
    $("f-empty").checked = showEmpty;
    $("f-guide").value = params.get("guide");
    applyFilters();
  }
  if (!mapFitted) {
    const points = DATA.places.map((place) => [place.lat, place.lon]);
    if (points.length === 1) {
      map.setView(points[0], 8);
    } else if (points.length) {
      map.fitBounds(L.latLngBounds(points).pad(0.2));
    }
    mapFitted = true;
  }
  const visible = DATA.places.filter(matches);
  if (params.get("guide") && visible.length) {
    map.fitBounds(L.latLngBounds(visible.map((place) => [place.lat, place.lon])).pad(0.2), {
      maxZoom: 9,
    });
  }
  const want = params.get("place");
  if (want && places[want]) {
    // If the current filters hide this place, clear them so its marker is back on the map.
    if (!matches(places[want])) {
      $("clear").click();
      if (!places[want].entries.length) {
        $("f-empty").checked = true;
        applyFilters();
      }
    }
    setTimeout(() => showOnMap(want), 50);
  }
}

// ---- Pages ---------------------------------------------------------------------

// "Read more": related books and articles, from read_more in the data. Nothing shows when the list is empty.
function readMore(items) {
  if (!items || !items.length) {
    return "";
  }
  return `<section class="panel read-more"><h2>Read more</h2><ul>${items.map((itemHtml) => `<li>${itemHtml}</li>`).join("")}</ul></section>`;
}

function crumbs(...parts) {
  return `<nav class="crumbs" aria-label="Breadcrumb">${parts.map(([text, href]) => (href ? `<a href="${esc(href)}">${esc(text)}</a>` : `<span>${esc(text)}</span>`)).join(" › ")}</nav>`;
}

// Adds a place's passages and today's notes (from places/<id>.json) to the map data.
function loadPlaceDetails(id) {
  return fetch(`places/${encodeURIComponent(id)}.json?v=${DATA.version || ""}`)
    .then((response) => {
      if (!response.ok) {
        throw new Error(`places/${id}.json: ${response.status}`);
      }
      return response.json();
    })
    .then((details) => {
      // The site was updated since this page loaded: the entries may no longer line up.
      if (details.version !== DATA.version) {
        throw new Error("stale");
      }
      const place = places[id];
      place.notes_html = details.notes_html;
      place.entries.forEach((entry, i) => Object.assign(entry, details.entries[i]));
      place.loaded = true;
    });
}

// ---- The small map on a place page --------------------------------------------------

const MINIMAP_ZOOM = 8;
const MINIMAP_NEARBY = 40; // most nearby places to show around it
let minimap = null;

// Draws the small map in a place page's "today" box: the place in the middle, with nearby
// places as small dots around it. Clicking a dot opens that place's page.
function setUpMinimap(place) {
  if (minimap) {
    minimap.remove();
    minimap = null;
  }
  const holder = $("minimap");
  if (!place || !holder || typeof L === "undefined") {
    return;
  }
  const touch = L.Browser.mobile;
  minimap = L.map(holder, {
    scrollWheelZoom: false,
    dragging: !touch, // on a phone, a finger on the map scrolls the page instead
  }).setView([place.lat, place.lon], MINIMAP_ZOOM);
  tileLayer().addTo(minimap);
  const here = L.latLng(place.lat, place.lon);
  const nearby = DATA.places
    .filter((other) => other.id !== place.id && other.entries.length)
    .filter((other) => other.lat !== place.lat || other.lon !== place.lon)
    .map((other) => ({ other, distance: here.distanceTo([other.lat, other.lon]) }))
    .sort((first, second) => first.distance - second.distance)
    .slice(0, MINIMAP_NEARBY);
  for (const { other } of nearby) {
    const marker = L.marker([other.lat, other.lon], { icon: markerIcon(other, "nearby") });
    marker.bindTooltip(esc(other.name));
    marker.on("click", () => {
      location.hash = "#/place/" + other.id;
    });
    marker.addTo(minimap);
  }
  L.marker(here, { icon: markerIcon(place, "here"), keyboard: false, zIndexOffset: 1000 })
    .bindTooltip(esc(place.name))
    .addTo(minimap);
}

function placePage(id) {
  const place = places[id];
  if (!place) {
    return notFound("No place with that name yet.");
  }
  const others = new Set([
    ...place.former_names,
    ...place.entries.map((entry) => entry.name_in_guide),
  ]);
  others.delete(place.name);
  const illus = illustrationsFor(id).filter((item) => item.src); // only ones with a picture
  const first = place.entries[0];
  const groups = byGuide(place);
  const kids = childrenOf(id);

  // One passage: its label (when a guide has several), fact box, picture, quote and source.
  const entryBlock = (entry, several) => {
    const guide = guides[entry.guide];
    const pages = pageRef(entry.page);
    const facts = entry.facts.length
      ? `<div class="facts-box"><p class="facts-head">From the ${esc(guide.year)} guide</p>${entry.facts.map((fact) => `<p>${esc(fact)}</p>`).join("")}</div>`
      : "";
    const pic = !entry.illustration
      ? ""
      : entry.image
        ? `<figure class="entry-illus">${zoomable({ src: entry.image, title: entry.illustration, guide: entry.guide, page: entry.page, place: place.id })}<figcaption>${esc(entry.illustration)}</figcaption></figure>`
        : `<p class="entry-illus-note">Shown in an illustration: “${esc(entry.illustration)}”</p>`;
    const more = `Read the full passage${pages ? ` (${pages})` : ""} ▾`;
    const quote = entry.mention
      ? `<p class="mention">Mentioned by name only${entry.summary ? `: ${esc(entry.summary)}` : "."}</p>`
      : !entry.quote_html
        ? entry.has_text
          ? `<p class="meta">This passage didn’t load. Try reloading the page.</p>`
          : ""
        : entry.excerpt_html
          ? `<blockquote class="quote"><div class="excerpt">${entry.excerpt_html}</div><div class="full" hidden>${entry.quote_html}</div></blockquote>
           <p class="more"><button type="button" class="btn" data-passage data-more="${esc(more)}" aria-expanded="false">${esc(more)}</button></p>`
          : `<blockquote class="quote">${entry.quote_html}</blockquote>`;
    return `<div class="entry">
      ${several ? `<h3 class="entry-label">${[pages, entry.section].filter(Boolean).map(esc).join('<span class="sep">·</span>')}</h3>` : ""}
      ${facts}${pic}${quote}
      <p class="source">${guideCitation(guide)}${entry.page ? ", " + esc(pageRef(entry.page)) : ""}${entry.section ? SEP + esc(entry.section) : ""}${entry.name_in_guide !== place.name ? `${SEP}as “${esc(entry.name_in_guide)}”` : ""}${guide.scan_url ? `${SEP}${scanLink(guide, entry.page)}` : ""}</p>
    </div>`;
  };

  // One section per guide; the first is open.
  const guideSection = ({ guide, entries }, i) => {
    const several = entries.length > 1;
    const meta = dotted(
      [
        `${surname(guide.author)}, ${guide.year}`,
        pagesText(entries),
        several ? "" : entries[0].section,
      ]
        .filter(Boolean)
        .map(esc),
    );
    return `<details class="panel guide-section"${i === 0 ? " open" : ""}>
      <summary><span class="gs-title"><i>${esc(guide.short_title)}</i></span> <span class="gs-meta">${meta}</span></summary>
      <div class="gs-body">${entries.map((entry) => entryBlock(entry, several)).join("")}</div>
    </details>`;
  };

  // Next and previous place in the same guide, by page.
  let pager = "";
  if (first) {
    const guide = guides[first.guide];
    const inGuide = DATA.places
      .flatMap((place) =>
        place.entries
          .filter((entry) => entry.guide === guide.id)
          .slice(0, 1) // a place with several entries is listed once, at its first page
          .map((entry) => ({ place, page: firstNum(entry.page) })),
      )
      .sort(
        (first, second) =>
          first.page - second.page || first.place.name.localeCompare(second.place.name),
      );
    const index = inGuide.findIndex((row) => row.place.id === id);
    const prev = inGuide[index - 1],
      next = inGuide[index + 1];
    if (prev || next) {
      pager = `<nav class="pager" aria-label="In ${esc(guide.short_title)}">
        ${prev ? `<a href="#/place/${esc(prev.place.id)}">← ${esc(prev.place.name)}</a>` : "<span></span>"}
        <span class="meta">In <i>${esc(guide.short_title)}</i></span>
        ${next ? `<a href="#/place/${esc(next.place.id)}">${esc(next.place.name)} →</a>` : "<span></span>"}
      </nav>`;
    }
  }

  const lat = place.lat.toFixed(4),
    lon = place.lon.toFixed(4);
  const query = encodeURIComponent(place.name);
  return `
    ${crumbs(["Map", "#/"], ...(place.regions.length === 1 ? [[place.region, "#/places"]] : []), ...ancestors(place).map((ancestor) => [ancestor.name, "#/place/" + ancestor.id]), [place.name])}
    <h1>${esc(place.name)}</h1>
    <p class="meta-line">${dotted([label(place.category), place.region, coordText(place)].filter(Boolean).map(esc))}
     ${SEP}<a href="#/?place=${esc(place.id)}">Show on map</a>${SEP}<a href="#/place/${esc(place.id)}/get-there">Get there</a>
      ${place.parent ? `<br>In ${placeLink(places[place.parent])}` : ""}
      ${others.size ? `<br>Also called: ${esc([...others].join(", "))}` : ""}</p>

    <div class="place-grid">
      <div class="place-main">
        ${groups.length > 1 ? `<p class="guide-count">In ${groups.length} guides</p>` : ""}
        ${groups.length ? groups.map(guideSection).join("") : `<section class="panel"><p class="meta">No guide entries yet.</p></section>`}
        ${illus.length ? `<section class="panel"><h2>${esc(DATA.site.gallery.place_heading)}</h2>${gallery(illus)}</section>` : ""}
        ${
          kids.length
            ? `<section class="panel"><h2>Places in ${esc(place.name)}</h2>
          <ul class="sub-places">${kids.map((child) => `<li>${placeBadge(child)}${placeLink(child)}${child.entries.length ? ` <span class="meta">${citeAll(child)}</span>` : ""}</li>`).join("")}</ul>
        </section>`
            : ""
        }
        ${readMore(place.read_more)}
        ${pager}
      </div>
      <div class="place-side">
        <section class="panel today">
          ${place.photos.length ? place.photos.map((photo) => `<figure class="photo"><img src="${esc(photo.src)}" alt="${esc(photo.caption || place.name)}" loading="lazy">${photo.caption ? `<figcaption>${esc(photo.caption)}</figcaption>` : ""}</figure>`).join("") : ""}
          <h2>Back over the range: today</h2>
          <p class="badges">${statusBadge(place)} ${visitedBadge(place)}</p>
          ${place.status_summary ? `<p>${esc(place.status_summary)}</p>` : ""}
          ${place.status_source ? `<p class="meta status-source">Source: ${esc(place.status_source)}</p>` : ""}
          ${place.notes_html || ""}
          ${place.tags.length ? `<p class="tags">${place.tags.map((tag) => `<span class="tag">${esc(tag)}</span>`).join(" ")}</p>` : ""}
          <div id="minimap" class="minimap" role="img" aria-label="${esc(DATA.site.minimap.label.replace("{place}", place.name))}"></div>
          <p class="minimap-link"><a href="#/?place=${esc(place.id)}">${esc(DATA.site.minimap.big_map_link)}</a></p>
        </section>
        <section class="panel" id="get-there">
          <h2>Get there</h2>
          <p class="meta">${lat}, ${lon}${place.coords_source ? SEP + esc(place.coords_source) : ""}${place.precision !== "exact" ? `${SEP}<span class="approx">${esc(place.precision)} location</span>` : ""}</p>
          <p class="buttons">
            <a class="btn" href="https://www.google.com/maps/search/?api=1&query=${lat},${lon}" target="_blank" rel="noopener">Google Maps ↗</a>
            <a class="btn" href="https://maps.apple.com/?ll=${lat},${lon}&q=${query}" target="_blank" rel="noopener">Apple Maps ↗</a>
            <a class="btn" href="https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=13/${lat}/${lon}" target="_blank" rel="noopener">OpenStreetMap ↗</a>
            <button type="button" class="btn" data-copy="${lat}, ${lon}">Copy coordinates</button>
          </p>
          <p class="disclaimer">Locations come from old guidebooks and may be approximate. Some places are on private land, closed, unsafe or no longer there. This site does not know the current state of any place and takes no responsibility for visits. <a href="#/about/visiting-these-places">More</a>.</p>
        </section>
        ${citeBox(DATA.site.citing.title.replace("{name}", place.name), "#/place/" + place.id)}
      </div>
    </div>`;
}

// The About section on using and citing the data; build.py checks that it exists.
const citingSectionLink = () => "#/about/" + encodeURIComponent(DATA.site.citing.about_section);

// A ready-made citation for a page, with the date it was read. Its words are in site.yml, citing:.
function citeBox(title, hash) {
  const words = DATA.site.citing;
  const address = DATA.site.url || location.origin + location.pathname;
  const today = new Date().toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
  const text = words.citation
    .replace("{title}", title)
    .replace("{date}", today)
    .replace("{address}", address + hash);
  const license = DATA.site.license;
  const reuse = license
    ? `<p class="meta">${esc(words.reuse.replace("{license}", license))} <a href="${citingSectionLink()}">${esc(words.details_link)}</a>.</p>`
    : "";
  return `<section class="panel cite">
      <h2>${esc(words.heading)}</h2>
      <p class="cite-text">${esc(text)}</p>
      <p><button type="button" class="btn" data-copy="${esc(text)}">${esc(words.copy_button)}</button></p>
      ${reuse}
    </section>`;
}

const FIRST_ROWS = 150;
let laterRows = [];
function addLaterRows() {
  const body = $("places-rows");
  if (!body || !laterRows.length) {
    return;
  }
  body.insertAdjacentHTML("beforeend", laterRows.splice(0, 400).join(""));
  if (laterRows.length) {
    setTimeout(addLaterRows, 0);
  }
}

// One row of the Places table. depth indents a sub-place under its town; a faded row is a town
// that doesn't match the filters itself but holds a place that does.
function placeRow(place, depth = 0, faded = false) {
  const indent = depth ? ` class="sub" style="padding-left:${0.6 + 1.2 * depth}em"` : "";
  const subMark = depth ? '<span class="sub-mark" aria-hidden="true">↳ </span>' : "";
  // Out of A-to-Z order, a sub-place says which town it is in.
  const parentLine =
    !depth && inParent(place) ? `<span class="meta in-parent">${esc(inParent(place))}</span>` : "";
  return `<tr${faded ? ' class="faded-row"' : ""}>
    <td${indent}>${subMark}${placeBadge(place)}${placeLink(place)}${newBadge(place)}${place.visited ? ' <span class="visited small">Visited</span>' : ""}${parentLine}</td>
    <td>${esc(place.region)}</td>
    <td>${place.entries.length ? citeAll(place, "<br>") : '<span class="meta">None yet</span>'}</td>
    <td>${statusBadge(place)}</td></tr>`;
}

// A to Z keeps each place's sub-places right under it, indented. Other sorts list them flat.
function placesRows(shown) {
  if ($("sort").value !== "name") {
    return shown.map((place) => placeRow(place));
  }
  const matched = new Set(shown.map((place) => place.id));
  const holdsMatch = new Set(
    shown.flatMap((place) => ancestors(place).map((ancestor) => ancestor.id)),
  );
  const rows = [];
  const add = (place, depth) => {
    if (matched.has(place.id) || holdsMatch.has(place.id)) {
      rows.push(placeRow(place, depth, !matched.has(place.id)));
    }
    for (const child of childrenOf(place.id)) {
      if (depth < 50) {
        add(child, depth + 1);
      }
    }
  };
  for (const place of DATA.places
    .filter((place) => !place.parent || !places[place.parent])
    .sort(byName)) {
    add(place, 0);
  }
  return rows;
}

function showPlacesRows(shown) {
  const rows = placesRows(shown);
  // Draw the first rows now and the rest just after, so a long list opens quickly.
  $("places-rows").innerHTML =
    rows.slice(0, FIRST_ROWS).join("") || `<tr><td colspan="4" class="empty">${NO_MATCH}</td></tr>`;
  laterRows = rows.slice(FIRST_ROWS);
  if (laterRows.length) {
    setTimeout(addLaterRows, 0);
  }
  $("filter-on").textContent = onCount(
    filtersInUse([...FILTER_MENUS, ...FILTER_CHECKS]) +
      ($("search").value.trim() ? 1 : 0) +
      (chosenCategories.size ? 1 : 0),
  );
}

// Moves the shared filters onto the Places page. The box starts folded on a phone.
function showPlacesFilters() {
  moveFiltersTo($("filter-slot"), $("count-slot"));
  $("filter-box").open = window.innerWidth > 760;
  applyFilters();
}

function placesPage() {
  const words = DATA.site.places;
  return `
    <h1>Places</h1>
    <p class="lede">${esc(words.lede)
      .replace("{count}", DATA.places.length)
      .replace("{map}", `<a href="#/">${esc(words.map_link)}</a>`)}</p>
    <details class="filter-box" id="filter-box">
      <summary>${esc(words.filter_heading)} <span id="filter-on" class="more-count"></span></summary>
      <div id="filter-slot"></div>
    </details>
    <div id="count-slot"></div>
    <table class="table" id="places-table">
      <thead><tr><th>Place</th><th>Region</th><th>In the guides</th><th>Today</th></tr></thead>
      <tbody id="places-rows"></tbody>
    </table>
    ${DATA.places.length ? "" : underConstruction("Places are being added.")}`;
}

// ---- Filter and sort menus for shorter lists ---------------------------------------

// A row of menus for a list. The choices live in the page's address (…?sort=year), so a filtered
// list can be linked to and the back button undoes a choice. Each menu is { name, label, choices },
// where choices are [value, text] pairs and the first is the default. A menu left with nothing to
// pick is left out: "All books" plus one book narrows nothing. A menu can say otherwise with
// useful: true, as the Signed menu does when only some pictures carry its one name.
function listControls(menus, params, countWords, shown, total) {
  const useful = menus.filter(
    (menu) => menu.useful ?? menu.choices.filter(([value]) => value).length > 1,
  );
  if (!useful.length) {
    return "";
  }
  const fields = useful.map(
    (menu) =>
      `<label class="field">${esc(menu.label)}<select name="${esc(menu.name)}">${menu.choices
        .map(([value, text]) => optionTag(value, text, chosen(params, menu)))
        .join("")}</select></label>`,
  );
  return `<form class="list-controls" data-address-form>${fields.join("")}</form>
    <p class="count list-count">${esc(countWords.replace("{shown}", shown).replace("{total}", total))}</p>`;
}
// The choice made in a menu, or its default when the address has none (or an unknown one).
function chosen(params, menu) {
  const value = params.get(menu.name) || "";
  return menu.choices.some(([choice]) => choice === value) ? value : menu.choices[0][0];
}

// The words for these menus come from list_menus in data/site.yml.
const menuWords = () => DATA.site.list_menus;
// A "Sort by" menu offering these sorts, each named by sort_<name> in list_menus.
function sortMenu(sorts) {
  const words = menuWords();
  return {
    name: "sort",
    label: words.sort_label,
    choices: sorts.map((sort) => [sort, words[`sort_${sort}`]]),
  };
}
// "Over the Range" sorts under O: a leading "The" or "A" doesn't count.
const sortTitle = (guide) => guide.short_title.replace(/^(the|a|an)\s+/i, "");
const GUIDE_ORDER = {
  kind: (first, second) => first.year - second.year,
  year: (first, second) => first.year - second.year,
  title: (first, second) => sortTitle(first).localeCompare(sortTitle(second)),
  author: (first, second) => surname(first.author).localeCompare(surname(second.author)),
};

function guideItem(guide, showKind) {
  return `<li>
    ${dot(guideColor(guide))}${guideLink(guide)}, ${esc(guide.author)}, ${esc(guide.year)}
    <span class="meta">${SEP}${dotted([showKind ? esc(guide.kind) : "", guideStarted(guide.id) ? plural(placesIn(guide.id).length, "place") : esc(menuWords().coming_soon), esc(guide.covers)])}</span></li>`;
}

function guidesPage(params) {
  const words = menuWords();
  const menus = [
    {
      name: "kind",
      label: words.kind,
      choices: [["", words.all_kinds], ...kindsInUse().map((kind) => [kind, kind])],
    },
    {
      name: "show",
      label: words.show,
      choices: [
        ["", words.all_books],
        ["started", words.on_map],
        ["coming", words.coming_soon],
      ],
    },
    sortMenu(["kind", "year", "title", "author"]),
  ];
  const [kind, show, sort] = menus.map((menu) => chosen(params, menu));
  const shown = DATA.guides
    .filter((guide) => !kind || guide.kind === kind)
    .filter((guide) => !show || (show === "started") === guideStarted(guide.id))
    .sort(GUIDE_ORDER[sort]);
  const controls = listControls(
    menus,
    params,
    words.guides_count,
    shown.length,
    DATA.guides.length,
  );
  const lede = `<p class="lede">${esc(words.guides_lede)}</p>`;
  if (!shown.length) {
    return `<h1>Guides</h1>${lede}${controls}<p class="panel">${esc(words.no_match)}</p>`;
  }
  if (sort !== "kind") {
    return `<h1>Guides</h1>${lede}${controls}
      <section class="panel"><ul class="guide-list">${shown.map((guide) => guideItem(guide, true)).join("")}</ul></section>`;
  }
  return `<h1>Guides</h1>${lede}${controls}
    ${kindsInUse()
      .filter((bookKind) => shown.some((guide) => guide.kind === bookKind))
      .map(
        (bookKind) => `
      <section class="panel">
        <h2>${esc(bookKind)}</h2>
        <ul class="guide-list">${shown
          .filter((guide) => guide.kind === bookKind)
          .map((guide) => guideItem(guide, false))
          .join("")}</ul>
      </section>`,
      )
      .join("")}`;
}

// Each place in a guide once, at its first page; 'rest' holds any later entries.
function placesIn(guideId) {
  return DATA.places
    .map((place) => {
      const [entry, ...rest] = place.entries.filter((candidate) => candidate.guide === guideId);
      return entry && { place, entry, rest };
    })
    .filter(Boolean)
    .sort(
      (first, second) =>
        firstNum(first.entry.page) - firstNum(second.entry.page) ||
        first.place.name.localeCompare(second.place.name),
    );
}

function guidePage(id) {
  const guide = guides[id];
  if (!guide) {
    return notFound("No guide with that id.");
  }
  const subtitle = guide.title.startsWith(guide.short_title)
    ? guide.title.slice(guide.short_title.length).replace(/^[:.\s]+/, "")
    : guide.title;
  const list = placesIn(id);
  const shared = [
    ...new Set(
      DATA.illustrations.flatMap((collection) =>
        collection.items.filter((item) => item.guide === id).map(() => collection.id),
      ),
    ),
  ].map((cid) => collections[cid]);
  return `
    ${crumbs(["Guides", "#/guides"], [guide.kind, "#/guides"], [guide.short_title])}
    <div class="guide-head">
      ${guide.cover ? `<img class="cover" src="${esc(guide.cover)}" alt="Cover of ${esc(guide.short_title)}">` : `<div class="cover">${dot(guideColor(guide))}<span>${esc(guide.kind)}</span></div>`}
      <div>
        <h1><i>${esc(guide.short_title)}</i></h1>
        ${subtitle ? `<p class="subtitle">${esc(subtitle)}</p>` : ""}
        <p class="meta-line">${dotted([guide.author, guide.publisher, guide.year && `${guide.year} edition`, guide.first_published && guide.first_published !== guide.year ? `first published ${guide.first_published}` : ""].filter(Boolean).map(esc))}</p>
        <p class="buttons">
          ${guide.scan_url ? `<a class="btn" href="${esc(guide.scan_url)}" target="_blank" rel="noopener">Read it on the Internet Archive ↗</a>` : `<span class="btn disabled">Scan link coming soon</span>`}
          ${guide.hathitrust_url ? `<a class="btn" href="${esc(guide.hathitrust_url)}" target="_blank" rel="noopener">HathiTrust ↗</a>` : ""}
          <a class="btn" href="#/?guide=${esc(guide.id)}">Show its places on the map</a>
        </p>
        ${guide.summary_html}
      </div>
    </div>
    <div class="two-col">
      <section class="panel">
        <h2>Places in this book, in page order</h2>
        ${list.length ? `<ol class="page-order">${list.map(({ place, entry, rest }) => `<li>${placeLink(place)} <span class="meta">${esc(pageRef(entry.page))}${rest.length ? `, also ${esc(pagesText(rest))}` : ""}${!entry.has_text && entry.illustration ? " (illustration)" : ""}${entry.mention ? " (mentioned by name)" : ""}</span></li>`).join("")}</ol>` : underConstruction("Not started yet.")}
      </section>
      <div>
      <section class="panel">
        <h2>At a glance</h2>
        <dl class="glance">
          <dt>Kind of book</dt><dd>${esc(guide.kind)}</dd>
          ${guide.covers ? `<dt>Covers</dt><dd>${esc(guide.covers)}</dd>` : ""}
          <dt>Transcribed so far</dt><dd>${esc(coverage(guide))}</dd>
          <dt>Places on the map</dt><dd>${list.length}</dd>
          <dt>Map color</dt><dd>${dot(guideColor(guide))}${esc(guideColor(guide))}</dd>
          ${shared.length ? `<dt>Illustrations</dt><dd>${shared.map((collection) => `<a href="#/illustrations/${esc(collection.id)}">${esc(collection.title)}</a>`).join(", ")}</dd>` : ""}
        </dl>
      </section>
      ${readMore(guide.read_more)}
      </div>
    </div>`;
}

function comparePage(params) {
  const guideA = guides[params.get("a")] ? params.get("a") : DATA.guides[0]?.id;
  const guideB =
    params.get("b") && (params.get("b") === "today" || guides[params.get("b")])
      ? params.get("b")
      : "today";
  const region = params.get("region") || "",
    tag = params.get("tag") || "";
  // Only states and provinces with a place of their own in a guide. (A big feature such as the
  // Rocky Mountains spans many, but shouldn't add Alberta to the list on its own.)
  const regions = [
    ...new Set(
      DATA.places
        .filter((place) => place.entries.length && place.regions.length === 1)
        .map((place) => place.regions[0]),
    ),
  ].sort();
  const tags = [...new Set(DATA.places.flatMap((place) => place.tags))].sort();
  const guideOptions = (selected) =>
    DATA.guides
      .map((guide) =>
        optionTag(
          guide.id,
          `${surname(guide.author)}, ${guide.short_title} (${guide.year})`,
          selected,
        ),
      )
      .join("");

  const inA = (place) => place.entries.some((entry) => entry.guide === guideA);
  const inB = (place) =>
    guideB === "today" || place.entries.some((entry) => entry.guide === guideB);
  const rows = DATA.places
    .filter((place) => (guideB === "today" ? inA(place) : inA(place) || inB(place)))
    .filter(
      (place) => (!region || place.regions.includes(region)) && (!tag || place.tags.includes(tag)),
    )
    .sort(
      (first, second) =>
        firstNum(first.entries.find((entry) => entry.guide === guideA)?.page ?? 1e9) -
          firstNum(second.entries.find((entry) => entry.guide === guideA)?.page ?? 1e9) ||
        first.name.localeCompare(second.name),
    );

  const count = (statuses) => rows.filter((place) => statuses.includes(place.status)).length;
  const cell = (place, guideId) => {
    const entry = place.entries.find((candidate) => candidate.guide === guideId);
    return entry
      ? `${entry.mention && !entry.summary ? `<span class="meta">Mentioned by name</span>` : `<q>${esc(snippet(entry, 140))}</q>`} <span class="meta">${esc(pagesText(place.entries.filter((candidate) => candidate.guide === guideId)))}</span>`
      : guides[guideId].complete
        ? `<span class="meta">Not in this guide</span>`
        : `<span class="meta" title="Not found in the pages entered so far">—</span>`;
  };
  const colHead = (guide) =>
    `${esc(surname(guide.author))}, ${esc(guide.year)}<br><span class="th-note">Transcribed: ${esc(coverage(guide))}</span>`;
  const today = (place) =>
    `${statusBadge(place)} ${place.status_summary ? esc(place.status_summary) : ""}`;
  const firstGuide = guides[guideA];
  const rowsA = rows.filter(inA);
  const pages = rowsA
    .map((place) => place.entries.find((entry) => entry.guide === guideA))
    .filter(Boolean)
    .map((entry) => firstNum(entry.page))
    .filter(Boolean);

  return `
    <h1>Then and now</h1>
    <p class="lede">Line the guides up against each other and against today. Every row links to the full entry.</p>
    <form class="compare-form" id="compare-form" data-address-form>
      <label class="field">Compare <select name="a">${guideOptions(guideA)}</select></label>
      <label class="field">with <select name="b">${optionTag("today", "Today", guideB)}${guideOptions(guideB)}</select></label>
      <label class="field">Places <select name="region">${optionTag("", "Everywhere", region)}${regions.map((regionName) => optionTag(regionName, regionName, region)).join("")}</select></label>
      <label class="field">Theme <select name="tag">${optionTag("", "Any theme", tag)}${tags.map((tagName) => optionTag(tagName, label(tagName), tag)).join("")}</select></label>
    </form>
    ${
      firstGuide
        ? `<div class="two-col compare-top">
      <section class="panel">
        <h2>These places today</h2>
        <dl class="glance">
          <dt>Still there</dt><dd>${count(["extant", "thriving", "transformed", "declined"])}</dd>
          <dt>Renamed or absorbed</dt><dd>${count(["renamed", "absorbed"])}</dd>
          <dt>Ghost town or gone</dt><dd>${count(["ghost-town", "gone"])}</dd>
          <dt>Unknown</dt><dd>${count(["unknown"])}</dd>
          <dt>Not researched yet</dt><dd>${count(["not-researched"])}</dd>
        </dl>
      </section>
      <section class="panel">
        <h2>In the guides</h2>
        <p>${plural(rowsA.length, "place")}${pages.length ? `${SEP}${esc(pageRef(Math.min(...pages) === Math.max(...pages) ? String(pages[0]) : `${Math.min(...pages)}-${Math.max(...pages)}`))}` : ""}${SEP}<i>${esc(firstGuide.short_title)}</i>, ${esc(firstGuide.year)}</p>
        <p class="meta">Counts come straight from the entries; nothing here is written by hand.</p>
      </section>
    </div>
    <table class="table compare-table">
      <thead><tr><th>Place</th><th>${colHead(firstGuide)}</th><th>${guideB === "today" ? "Today" : colHead(guides[guideB])}</th></tr></thead>
      <tbody>${
        rows
          .map(
            (place) =>
              `<tr><td>${placeLink(place)}</td><td>${cell(place, guideA)}</td><td>${guideB === "today" ? today(place) : cell(place, guideB)}</td></tr>`,
          )
          .join("") || `<tr><td colspan="3" class="meta">No places match.</td></tr>`
      }</tbody>
    </table>`
        : underConstruction("Add a guide to compare.")
    }`;
}

// A collection is a book's plates, one artist's work, or an archive's holding.
const COLLECTION_KINDS = [
  ["book", "From the books"],
  ["artist", "By artist"],
  ["archive", "From archives and libraries"],
];

// One line on where a collection's pictures come from; a book's links to its guide page.
function collectionSource(collection) {
  if (!collection.source) {
    return "";
  }
  const guide = collection.kind === "book" && guides[collection.guide];
  return guide
    ? `<a href="#/guide/${esc(guide.id)}">${esc(collection.source)}</a>`
    : esc(collection.source);
}

function collectionCard(collection) {
  const first = collection.items.find((item) => item.src) || {};
  const picture = collection.cover_thumb || collection.cover || first.thumb || first.src;
  return `
      <a class="card" href="#/illustrations/${esc(collection.id)}">
        ${picture ? `<img src="${esc(picture)}" alt="" loading="lazy">` : missingImage()}
        <h2>${esc(collection.title)}</h2>
        <p class="meta">${dotted([collection.items.length ? plural(collection.items.length, "item") : "Coming soon", esc(collection.source), esc(collection.dates)])}</p>
      </a>`;
}

function illustrationsPage() {
  const groups = COLLECTION_KINDS.map(([kind, heading]) => ({
    heading,
    collections: DATA.illustrations.filter((collection) => collection.kind === kind),
  })).filter((group) => group.collections.length);
  const showHeadings = groups.length > 1;
  return `
    <h1>Illustrations</h1>
    <p class="lede">Engravings, maps and other illustrations from the guides, grouped by collection. Each illustration is linked to the place it shows, so it also appears on that place’s page and in its map popup.</p>
    ${
      groups
        .map(
          (group) => `
      ${showHeadings ? `<h2 class="cards-heading">${esc(group.heading)}</h2>` : ""}
      <section class="cards">${group.collections.map(collectionCard).join("")}</section>`,
        )
        .join("") ||
      `<section class="cards">${underConstruction("Collections are being added.")}</section>`
    }
    <p class="meta">On the map, tick “Only places with illustrations” to see where they are.</p>`;
}

const bookOrder = (item) => DATA.guides.findIndex((guide) => guide.id === item.guide);
// Where a picture's place sorts: by name, with pictures of no place last.
const placeSortName = (item) => places[item.place]?.name || "\uffff";
const PICTURE_ORDER = {
  page: (first, second) =>
    bookOrder(first) - bookOrder(second) || firstNum(first.page) - firstNum(second.page),
  title: (first, second) => first.title.localeCompare(second.title),
  place: (first, second) => placeSortName(first).localeCompare(placeSortName(second)),
};

// A collection's pictures, with menus to narrow them by book, signature, and place, and to sort.
function collectionGallery(collection, params) {
  const items = collection.items;
  const bookIds = new Set(items.map((item) => item.guide));
  // Each signature is { name, collection }; the menu goes by name.
  const signerNames = (item) => item.signed.map((credit) => credit.name);
  const signers = [...new Set(items.flatMap(signerNames))].sort();
  const words = menuWords();
  const menus = [
    {
      name: "book",
      label: words.book,
      choices: [
        ["", words.all_books],
        ...DATA.guides
          .filter((guide) => bookIds.has(guide.id))
          .map((guide) => [guide.id, guide.short_title]),
      ],
    },
    {
      name: "signed",
      label: words.signed,
      choices: [["", words.anyone], ...signers.map((name) => [name, name])],
      // One name still narrows the list when some pictures are unsigned.
      useful:
        signers.length > 1 ||
        (signers.length === 1 && items.some((item) => !signerNames(item).length)),
    },
    {
      name: "shows",
      label: words.shows,
      choices: [
        ["", words.any],
        ["with", words.a_place],
        ["without", words.no_place],
      ],
    },
    sortMenu(["page", "title", "place"]),
  ];
  const [book, signed, shows, sort] = menus.map((menu) => chosen(params, menu));
  const shown = items
    .filter((item) => !book || item.guide === book)
    .filter((item) => !signed || signerNames(item).includes(signed))
    .filter((item) => !shows || (shows === "with") === Boolean(places[item.place]))
    .sort(PICTURE_ORDER[sort]);
  const controls = listControls(menus, params, words.pictures_count, shown.length, items.length);
  return controls + (shown.length ? gallery(shown) : `<p>${esc(words.no_match)}</p>`);
}

function collectionPage(id, params) {
  const collection = collections[id];
  if (!collection) {
    return notFound("No collection with that id.");
  }
  const books = DATA.guides.filter((guide) =>
    collection.items.some((item) => item.guide === guide.id),
  );
  return `
    ${crumbs(["Illustrations", "#/illustrations"], [collection.title])}
    <div class="collection-head${collection.cover ? " with-cover" : ""}">
      <div>
        <h1>${esc(collection.title)}</h1>
        ${collection.intro_html}
        <p class="meta-line">${dotted([collectionSource(collection), collection.gathers?.signed?.length ? `Signed ${collection.gathers.signed.map(esc).join(" or ")}` : "", collection.gathers?.stamped?.length ? `Stamped ${collection.gathers.stamped.map(esc).join(" or ")}` : "", esc(collection.dates)])}</p>
      </div>
      ${collection.cover ? `<img class="collection-cover" src="${esc(collection.cover)}" alt="">` : ""}
    </div>
    <section class="panel">
      <h2>${esc(DATA.site.gallery.collection_heading)}</h2>
      ${collection.items.length ? collectionGallery(collection, params) : underConstruction("Coming soon.")}
    </section>
    ${
      books.length
        ? `<section class="panel"><h2>Books that use them</h2>
      <table class="table"><thead><tr><th>Book</th><th>Year</th><th>Publisher</th><th>Illustrations</th></tr></thead>
      <tbody>${books.map((guide) => `<tr><td>${guideLink(guide)}, ${esc(guide.author)}</td><td>${esc(guide.year)}</td><td>${esc(guide.publisher)}</td><td>${collection.items.filter((item) => item.guide === guide.id).length}</td></tr>`).join("")}</tbody></table>
    </section>`
        : ""
    }`;
}

function textPage(name, section) {
  const html = DATA.pages[name] || "";
  const holder = document.createElement("div");
  holder.innerHTML = html;
  const heads = [...holder.querySelectorAll("h2[id]")];
  const side =
    heads.length > 3
      ? `<nav class="side-menu" aria-label="On this page"><ul>${heads.map((heading) => `<li><a href="#/${name}/${esc(heading.id)}">${esc(heading.textContent)}</a></li>`).join("")}</ul></nav>`
      : "";
  return `<div class="text-page${side ? " with-side" : ""}">${side}<article class="prose">${html}</article></div>`;
}

function notFound(message = "") {
  return `<h1>Not found</h1><p>${esc(message)} <a href="#/">Back to the map</a>.</p>`;
}

// ---- Router -------------------------------------------------------------------------

let shownBase = null; // the page now drawn, without ?view=
let shownPath = null; // the same, without any ?choices
function route() {
  const raw = location.hash.replace(/^#\/?/, "");
  const [path, query = ""] = raw.split("?");
  const params = new URLSearchParams(query);
  const [section, id, sub] = path.split("/").map(decodeURIComponent);

  // Opening, stepping through or closing the large view of a picture only changes ?view=,
  // so the page under it stays as it is.
  const view = params.get("view");
  params.delete("view");
  const base = path + (params.toString() ? "?" + params : "");
  if (base === shownBase) {
    showZoom(view);
    return;
  }
  shownBase = null;
  showZoom("");

  // Old links like #seattle-wa still open the place.
  if (section && !id && places[section]) {
    location.replace("#/place/" + section);
    return;
  }

  for (const link of document.querySelectorAll(".main-nav a")) {
    const nav = link.dataset.nav;
    const on =
      (nav === "map" && !section) ||
      nav === section ||
      (nav === "places" && section === "place") ||
      (nav === "guides" && section === "guide");
    if (on) {
      link.setAttribute("aria-current", "page");
    } else {
      link.removeAttribute("aria-current");
    }
  }

  if (!section) {
    document.title = "Back Over the Range";
    shownPath = null; // so coming back to a list starts at its top
    showMap(params);
    return;
  }

  $("map-page").hidden = true;
  moveFiltersHome();
  zoomList = [];
  currentPlace = section === "place" ? id : "";
  let html, title;
  switch (section) {
    case "place":
      // The guides' passages live in a small file per place; fetch it the first time.
      if (places[id] && !places[id].loaded) {
        $("page").innerHTML = `<p class="panel loading">Loading ${esc(places[id].name)}…</p>`;
        const here = location.hash;
        loadPlaceDetails(id)
          .catch((error) => {
            places[id].loaded = error.message === "stale" ? "stale" : "failed";
            console.error(error);
          })
          .then(() => location.hash === here && route());
        return;
      }
      html =
        places[id]?.loaded === "stale"
          ? `<p class="panel">The site was updated while this page was open. <a href="#" onclick="location.reload(); return false">Reload</a> to see the latest.</p>`
          : placePage(id);
      title = places[id]?.name;
      break;
    case "places":
      html = placesPage();
      title = "Places";
      break;
    case "guides":
      html = guidesPage(params);
      title = "Guides";
      break;
    case "guide":
      html = guidePage(id);
      title = guides[id]?.short_title;
      break;
    case "compare":
      html = comparePage(params);
      title = "Compare";
      break;
    case "illustrations":
      html = id ? collectionPage(id, params) : illustrationsPage();
      title = id ? collections[id]?.title : "Illustrations";
      break;
    case "about":
      html = textPage("about");
      title = "About";
      break;
    case "learn-more":
      html = textPage("learn-more");
      title = "Learn more";
      break;
    default:
      html = notFound("That page doesn’t exist.");
  }
  document.title = (title ? title + " · " : "") + "Back Over the Range";
  $("page").innerHTML = html;
  setUpMinimap(section === "place" && places[id]?.loaded === true ? places[id] : null);
  if (section === "places") {
    showPlacesFilters();
  }

  // Jump to a section (#/about/contact, #/place/x/get-there) or to the top.
  const target = section === "place" ? sub : id;
  const element = target && $(target);
  // A new filter or sort on the same page keeps your place on it.
  if (element && section !== "illustrations") {
    element.scrollIntoView({ block: "start" });
  } else if (path !== shownPath) {
    window.scrollTo(0, 0);
  }
  shownBase = base;
  shownPath = path;
  showZoom(view);
}

// Page interactions that need JavaScript.
document.addEventListener("click", (event) => {
  if (event.target.closest(".skip")) {
    // Jump to the content without changing the address (the router owns the #).
    event.preventDefault();
    $("view").focus();
    return;
  }
  const zoom = event.target.closest("[data-zoom]");
  if (zoom) {
    openZoom(Number(zoom.dataset.zoom));
    return;
  }
  const toggle = event.target.closest("[data-passage]");
  if (toggle) {
    const box = toggle.closest(".entry");
    const open = toggle.getAttribute("aria-expanded") !== "true";
    box.querySelector(".excerpt").hidden = open;
    box.querySelector(".full").hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
    toggle.textContent = open ? "Show less ▴" : toggle.dataset.more;
    if (!open) {
      box.scrollIntoView({ block: "nearest" });
    }
    return;
  }
  const copy = event.target.closest("[data-copy]");
  if (copy) {
    const text = copy.dataset.copy;
    const label = copy.dataset.label || (copy.dataset.label = copy.textContent);
    const done = () => {
      copy.textContent = DATA.site.citing.copied;
      setTimeout(() => (copy.textContent = label), 1600);
    };
    if (navigator.clipboard) {
      navigator.clipboard
        .writeText(text)
        .then(done, () => prompt(DATA.site.citing.copy_prompt, text));
    } else {
      prompt(DATA.site.citing.copy_prompt, text);
    }
  }
});
document.addEventListener("change", (event) => {
  // Forms whose choices live in the page's address: changing one opens the same page with them.
  const form = event.target.closest("form[data-address-form]");
  if (form) {
    const choices = [...new FormData(form)].filter(([, value]) => value);
    location.hash = location.hash.split("?")[0] + "?" + new URLSearchParams(choices).toString();
  }
});

const MARQUEE_SPEED = 50; // pixels per second

// ---- Header, marquee and footer ---------------------------------------------------

function showFrame(data) {
  const site = data.site || {};
  if (site.tagline) {
    $("tagline").textContent = site.tagline;
  }
  if (site.intro) {
    $("intro").textContent = site.intro;
    $("intro").hidden = false;
  }
  $("marquee-pause").addEventListener("click", (event) => {
    const paused = $("marquee").classList.toggle("paused");
    event.currentTarget.setAttribute("aria-pressed", String(paused));
    event.currentTarget.firstElementChild.textContent = paused ? "▶" : "⏸";
    event.currentTarget.lastElementChild.textContent = paused
      ? "Play the scrolling text"
      : "Pause the scrolling text";
  });
  if (site.marquee && site.marquee.length) {
    // The text is repeated to fill the screen twice over, then slid left by
    // exactly half, so it loops without a gap. CSS does the moving, which is
    // smoother than the old <marquee> tag.
    const text = "★ " + site.marquee.join(" ★ ") + "\u00a0"; // the next copy supplies the closing ★
    const track = $("marquee-track");
    $("marquee").hidden = false;
    const fill = () => {
      track.innerHTML = `<span>${esc(text)}</span>`;
      const width = track.firstElementChild.offsetWidth || 1;
      const copies = Math.max(1, Math.ceil(window.innerWidth / width));
      const half = Array.from(
        { length: copies },
        (unused, i) => `<span${i ? ' aria-hidden="true"' : ""}>${esc(text)}</span>`,
      ).join("");
      track.innerHTML = half + half.replace(/<span>/g, '<span aria-hidden="true">');
      $("marquee").style.setProperty("--marquee-time", `${(width * copies) / MARQUEE_SPEED}s`);
    };
    fill();
    if (document.fonts) {
      document.fonts.ready.then(fill);
    } // the width changes once the font loads
    let resizeTimer;
    window.addEventListener("resize", () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(fill, 250);
    });
  }
  if (data.updated) {
    $("updated").innerHTML = SEP + "Last updated " + fmtDate(data.updated);
  }
  if (site.license) {
    const license = site.license_url
      ? `<a href="${esc(site.license_url)}" rel="license">${esc(site.license)}</a>`
      : esc(site.license);
    $("license").innerHTML =
      SEP +
      esc(site.citing.footer).replace("{license}", license) +
      SEP +
      `<a href="${citingSectionLink()}">${esc(site.citing.footer_link)}</a>`;
  }

  const code = site.goatcounter;
  if (!code) {
    return;
  }
  const base = `https://${code}.goatcounter.com`;
  // Count this visit.
  const script = document.createElement("script");
  script.async = true;
  script.src = "https://gc.zgo.at/count.js";
  script.dataset.goatcounter = base + "/count";
  document.body.appendChild(script);
  // Show the running total for the whole site.
  fetch(base + "/counter/TOTAL.json")
    .then((response) => (response.ok ? response.json() : Promise.reject(response.status)))
    .then((visits) => {
      const digits = String(visits.count || "").replace(/\D/g, "");
      if (!digits) {
        return;
      }
      $("visitor-digits").innerHTML = digits
        .padStart(6, "0")
        .split("")
        .map((digit) => `<span>${digit}</span>`)
        .join("");
      $("visitors").hidden = false;
    })
    .catch(() => {}); // the counter is decoration; never break the site over it
}

// ---- Start ----------------------------------------------------------------------------

fetch("data.json")
  .then((response) => response.json())
  .then((data) => {
    DATA = data;
    DATA.illustrations ||= [];
    DATA.pages ||= {};
    guides = Object.fromEntries(data.guides.map((guide) => [guide.id, guide]));
    places = Object.fromEntries(data.places.map((place) => [place.id, place]));
    collections = Object.fromEntries(
      data.illustrations.map((collection) => [collection.id, collection]),
    );
    showFrame(data);
    setUpZoom();
    setUpMap();
    setUpFilters();
    renderKey();
    applyFilters();
    window.addEventListener("hashchange", route);
    route();
  })
  .catch((error) => {
    $("page").innerHTML =
      `<p class="panel">Could not load the data (${esc(error.message)}). If you opened index.html directly, run the local preview instead (see README).</p>`;
    console.error(error);
  });
