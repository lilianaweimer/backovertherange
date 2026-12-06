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
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
const label = (s) =>
  String(s)
    .replace(/-/g, " ")
    .replace(/^\w/, (c) => c.toUpperCase());
// "p. 53", "pp. 53–54", "p. xii"; a word like "frontispiece" or "facing p. 40" is shown as written.
const pageRef = (p) => {
  if (!p) {
    return "";
  }
  const s = String(p);
  if (!/^(\d|[ivxlcdm]+\b)/i.test(s)) {
    return s;
  }
  return (/[-–,]/.test(s) ? "pp. " : "p. ") + s.replace("-", "–");
};
const surname = (author) => String(author).trim().split(/\s+/).pop();
const firstNum = (p) => parseInt(String(p), 10) || 0;
const plural = (n, one, many = one + "s") => `${n} ${n === 1 ? one : many}`;
const fmtDate = (iso) => {
  const d = new Date(iso + "T12:00:00");
  return isNaN(d) ? iso : d.toLocaleDateString("en-US");
};
// "yes" -> "", 2018 -> "2018", 2018-07 -> "July 2018", 2018-07-10 -> "July 10, 2018".
const fmtVisited = (v) => {
  const m = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?$/.exec(String(v || ""));
  if (!m) {
    return "";
  }
  if (!m[2]) {
    return m[1];
  }
  const d = new Date(+m[1], +m[2] - 1, +(m[3] || 15));
  return d.toLocaleDateString(
    "en-US",
    m[3] ? { month: "long", day: "numeric", year: "numeric" } : { month: "long", year: "numeric" },
  );
};
const coordText = (p) =>
  `${Math.abs(p.lat).toFixed(2)}° ${p.lat >= 0 ? "N" : "S"}, ${Math.abs(p.lon).toFixed(2)}° ${p.lon >= 0 ? "E" : "W"}`;

let DATA,
  guides = {},
  places = {},
  collections = {};

function kindsInUse() {
  return [...new Set(DATA.guides.map((g) => g.kind))].sort((a, b) => a.localeCompare(b));
}
function guideColor(g) {
  return g.color || FALLBACK_COLORS[DATA.guides.indexOf(g) % FALLBACK_COLORS.length];
}
// Sub-places: a place can name another as its 'parent' (Golden Gate Park in San Francisco).
let onMap = new Set(); // markers currently on the map
let kidsByParent; // built once: looking through every place for each place gets slow with thousands
function childrenOf(id) {
  if (!kidsByParent) {
    kidsByParent = {};
    for (const q of DATA.places) {
      if (q.parent) {
        (kidsByParent[q.parent] ||= []).push(q);
      }
    }
    for (const list of Object.values(kidsByParent)) {
      list.sort((a, b) => a.name.localeCompare(b.name));
    }
  }
  return kidsByParent[id] || [];
}
function ancestors(p) {
  const out = [];
  for (let q = places[p.parent]; q && out.length < 50; q = places[q.parent]) {
    out.unshift(q);
  }
  return out;
}
const inParent = (p) => (p.parent && places[p.parent] ? `In ${places[p.parent].name}` : "");
function placeGuides(p) {
  return [...new Set(p.entries.map((e) => e.guide))];
}
function placeColor(p) {
  const gs = placeGuides(p);
  if (!gs.length) {
    return NO_ENTRY_COLOR;
  }
  return gs.length > 1 ? MULTI_COLOR : guideColor(guides[gs[0]]);
}
let illusByPlace;
function illustrationsFor(placeId) {
  if (!illusByPlace) {
    illusByPlace = {};
    for (const c of DATA.illustrations) {
      for (const it of c.items) {
        // An item tagged into other collections is listed there too; count it once, from its home file.
        if (it.place && (it.home || c.id) === c.id) {
          (illusByPlace[it.place] ||= []).push({ ...it, collection: c });
        }
      }
    }
  }
  return illusByPlace[placeId] || [];
}
// A place's entries, one group per guide (oldest guide first, then by page).
function byGuide(p) {
  const groups = new Map();
  for (const e of p.entries) {
    if (!groups.has(e.guide)) {
      groups.set(e.guide, []);
    }
    groups.get(e.guide).push(e);
  }
  return [...groups].map(([gid, es]) => ({ g: guides[gid], es }));
}
// "p. 11", or "pp. 11, 17–22" for several entries in one guide.
function pagesText(es) {
  const ps = es.map((e) => e.page).filter(Boolean);
  if (!ps.length) {
    return "";
  }
  if (ps.length === 1) {
    return pageRef(ps[0]);
  }
  return "pp. " + ps.map((x) => String(x).replace("-", "–")).join(", ");
}
// "Wood, 1889 · pp. 11, 17–22 · Ingersoll, 1885 · p. 4" for lists.
function citeAll(p, sep = " <span class=sep>·</span> ") {
  return byGuide(p)
    .map(({ g, es }) => {
      const pages = pagesText(es);
      return `${esc(surname(g.author))}, ${esc(g.year)}${pages ? " <span class=sep>·</span> " + esc(pages) : ""}`;
    })
    .join(sep);
}
function snippet(e, max = 110) {
  if (e.summary) {
    return e.summary;
  }
  if (!e.has_text && e.illustration) {
    return `Illustration: ${e.illustration}`;
  }
  if (!e.has_text && e.facts?.length) {
    return e.facts.join(" ");
  }
  if (e.mention) {
    return "Mentioned by name";
  }
  const t = e.snippet || ""; // the build keeps the first 200 characters of plain text
  return t.length > max ? t.slice(0, max).replace(/\s+\S*$/, "") + "…" : t;
}
function statusBadge(p) {
  return `<span class="status status-${esc(p.status)}">${esc(STATUS_LABELS[p.status] || label(p.status))}</span>`;
}
function visitedBadge(p) {
  return p.visited
    ? `<span class="visited">Visited${fmtVisited(p.visited) ? " " + esc(fmtVisited(p.visited)) : ""}</span>`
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
  const linked = names.map((n) =>
    n.collection && collections[n.collection]
      ? `<a href="#/illustrations/${esc(n.collection)}">${esc(n.name)}</a>`
      : esc(n.name),
  );
  const list =
    linked.length < 3
      ? linked.join(" and ")
      : `${linked.slice(0, -1).join(", ")} and ${linked[linked.length - 1]}`;
  return `${word} ${list}`;
}
// A picture with its caption. The inline picture is the small copy the build makes (it.thumb);
// clicking it opens the full-size one in the large view.
function figure(it, cls = "") {
  const g = guides[it.guide];
  // The book on one line, then page, material and signatures, so a dot never starts a line.
  const rest = [esc(pageRef(it.page)), esc(it.material), credits("signed", it.signed)].filter(
    Boolean,
  );
  const bits = [
    g ? `<i>${esc(g.short_title)}</i>` : "",
    rest.join(" <span class=sep>·</span> "),
  ].filter(Boolean);
  // Name the place it shows, unless this is that place's own page.
  const where =
    it.place && places[it.place] && it.place !== currentPlace
      ? `<br><a href="#/place/${esc(it.place)}">${esc(places[it.place].name)}</a>`
      : "";
  return `<figure class="illus ${cls}">
    ${it.src ? zoomable(it) : `<div class="img-missing">Image coming soon</div>`}
    <figcaption><strong>${esc(it.title)}</strong>${bits.map((b) => "<br>" + b).join("")}${where}</figcaption>
  </figure>`;
}

// ---- Large view of an illustration --------------------------------------------------
// Click a picture on a page to see it large. Each one gets its own link (…?view=<file name>),
// and the arrows step through the pictures on that page.

let zoomList = []; // the pictures on the page now showing, in order
let currentPlace = ""; // the place whose page is showing, if any
// The picture as a button that opens the large view. 'it' needs src and title; guide, page,
// material, signatures, stamps and place are shown when there.
function zoomable(it) {
  let i = zoomList.findIndex((z) => z.src === it.src);
  if (i < 0) {
    const base = it.src
      .split("/")
      .pop()
      .replace(/\.[^.]+$/, "");
    let key = base;
    for (let n = 2; zoomList.some((z) => z.key === key); n++) {
      key = `${base}-${n}`;
    }
    i = zoomList.push({ ...it, key }) - 1;
  }
  return `<button type="button" class="zoom" data-zoom="${i}" aria-label="${esc(it.title)}: see it larger"><img src="${esc(it.thumb || it.src)}" alt="${esc(it.title)}" loading="lazy"></button>`;
}

let zoomAt = -1,
  zoomPushed = false, // true when opening it added a step to the browser's history
  zoomBackTo = null;
const zoomDlg = () => $("lightbox");

// The address of this page with ?view= set to 'key' (or removed when key is empty).
function hashWith(key) {
  const [path, query = ""] = location.hash.replace(/^#/, "").split("?");
  const params = new URLSearchParams(query);
  if (key) {
    params.set("view", key);
  } else {
    params.delete("view");
  }
  const q = params.toString();
  return "#" + (path || "/") + (q ? "?" + q : "");
}

function fillZoom(i) {
  const it = zoomList[i];
  const g = guides[it.guide];
  const pl = it.place && places[it.place];
  zoomAt = i;
  const img = $("lb-img");
  img.classList.add("loading");
  img.onload = img.onerror = () => img.classList.remove("loading");
  img.alt = it.title;
  img.src = it.src;
  $("lb-title").textContent = it.title;
  const rest = [
    esc(pageRef(it.page)),
    esc(it.material),
    credits("signed", it.signed),
    credits("stamped", it.stamped),
  ].filter(Boolean);
  $("lb-meta").innerHTML = [
    g
      ? `${esc(g.author)}, <a href="#/guide/${esc(g.id)}"><i>${esc(g.short_title)}</i></a> (${esc(g.year)})`
      : "",
    rest.join(" <span class=sep>·</span> "),
  ]
    .filter(Boolean)
    .join("<br>");
  $("lb-actions").innerHTML = pl
    ? `${it.place !== currentPlace ? `<a class="btn" href="#/place/${esc(it.place)}">See this place: ${esc(pl.name)}</a>` : ""}
       <a class="btn" href="#/?place=${esc(it.place)}">Show on map</a>`
    : "";
  const several = zoomList.length > 1;
  $("lb-count").textContent = several ? `${i + 1} of ${zoomList.length}` : "";
  $("lb-prev").hidden = $("lb-next").hidden = !several;
  // Fetch the neighbours now so stepping to them is instant.
  for (const d of [-1, 1]) {
    if (several) {
      new Image().src = zoomList[(i + d + zoomList.length) % zoomList.length].src;
    }
  }
}

// Open the large view at the picture named 'key', or close it when there's none.
function showZoom(key) {
  const dlg = zoomDlg();
  const i = key ? zoomList.findIndex((z) => z.key === key) : -1;
  if (i < 0) {
    zoomPushed = false;
    if (dlg.open) {
      dlg.close();
    }
    return;
  }
  fillZoom(i);
  if (!dlg.open) {
    zoomBackTo = document.activeElement;
    document.body.classList.add("lb-open");
    dlg.showModal();
    $("lb-close").focus();
  }
}

function openZoom(i) {
  history.pushState(null, "", hashWith(zoomList[i].key));
  zoomPushed = true;
  showZoom(zoomList[i].key);
}

function closeZoom() {
  if (zoomPushed) {
    history.back(); // the page's address without ?view=; the router then closes it
    return;
  }
  history.replaceState(null, "", hashWith(""));
  showZoom("");
}

function stepZoom(d) {
  if (zoomList.length < 2) {
    return;
  }
  const i = (zoomAt + d + zoomList.length) % zoomList.length;
  history.replaceState(null, "", hashWith(zoomList[i].key));
  fillZoom(i);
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
  const dlg = zoomDlg();
  $("lb-close").addEventListener("click", closeZoom);
  $("lb-prev").addEventListener("click", () => stepZoom(-1));
  $("lb-next").addEventListener("click", () => stepZoom(1));
  // Esc
  dlg.addEventListener("cancel", (ev) => {
    ev.preventDefault();
    closeZoom();
  });
  // A click on the dimmed area around the picture closes it.
  dlg.addEventListener("click", (ev) => {
    if (ev.target === dlg || ev.target.classList.contains("lb-stage")) {
      closeZoom();
    }
  });
  dlg.addEventListener("keydown", (ev) => {
    if (ev.key === "Tab") {
      // Keep the keyboard inside the large view until it's closed.
      const stops = [...dlg.querySelectorAll("button, a[href]")].filter(
        (el) => !el.hidden && el.offsetParent,
      );
      const first = stops[0],
        last = stops[stops.length - 1];
      if (ev.shiftKey && document.activeElement === first) {
        last.focus();
        ev.preventDefault();
      } else if (!ev.shiftKey && document.activeElement === last) {
        first.focus();
        ev.preventDefault();
      }
      return;
    }
    if (ev.altKey || ev.ctrlKey || ev.metaKey) {
      return;
    }
    if (ev.key === "ArrowLeft") {
      stepZoom(-1);
    } else if (ev.key === "ArrowRight") {
      stepZoom(1);
    } else {
      return;
    }
    ev.preventDefault();
  });
  // Swipe left or right on a phone.
  let touch = null;
  dlg.addEventListener(
    "touchstart",
    (ev) => (touch = ev.touches.length === 1 ? ev.touches[0] : null),
    { passive: true },
  );
  dlg.addEventListener("touchend", (ev) => {
    const t = ev.changedTouches[0];
    if (!touch || !t) {
      return;
    }
    const dx = t.clientX - touch.clientX,
      dy = t.clientY - touch.clientY;
    touch = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > 1.5 * Math.abs(dy)) {
      stepZoom(dx < 0 ? 1 : -1);
    }
  });
  dlg.addEventListener("close", () => {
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
const hasPassage = (e) => e.has_text || !!e.illustration || e.facts.length > 0;
const isNew = (p) =>
  p.entries.some(
    (e) =>
      hasPassage(e) &&
      e.added &&
      (Date.now() - new Date(e.added + "T12:00:00")) / 864e5 <= NEW_DAYS,
  );

// A guide with no entries yet is shown as coming soon.
const guideStarted = (gid) => DATA.places.some((p) => p.entries.some((e) => e.guide === gid));
// How far a guide has been entered: "pp. 9–29", "Complete" or "Not started yet".
function coverage(g) {
  if (g.complete) {
    return "Complete";
  }
  const nums = DATA.places.flatMap((p) =>
    p.entries
      .filter((e) => e.guide === g.id)
      .flatMap((e) => (String(e.page).match(/\d+/g) || []).map(Number)),
  );
  if (!nums.length) {
    return guideStarted(g.id) ? "Started" : "Not started yet";
  }
  const lo = Math.min(...nums),
    hi = Math.max(...nums);
  return lo === hi ? `p. ${lo}` : `pp. ${lo}–${hi}`;
}
// A link to the scan, opened at the passage's page when the page is a plain number.
function scanLink(g, page) {
  if (!g.scan_url) {
    return "";
  }
  const n = /^\s*\d+/.test(String(page)) ? firstNum(page) : 0;
  const ia = /archive\.org\/details\//.test(g.scan_url);
  const url = n && ia ? `${g.scan_url.replace(/\/?$/, "/")}page/${n}/` : g.scan_url;
  const text = n && ia ? `Page ${n} scan ↗` : "Open book scan ↗";
  return `<a href="${esc(url)}" target="_blank" rel="noopener">${text}</a>`;
}
const newBadge = (p) =>
  isNew(p) ? ' <img class="new" src="images/new.gif" alt="New" width="31" height="12">' : "";

// ---- The map ----------------------------------------------------------------

const MARKER_SIZE = 28; // pixels; keep in step with .place-marker in style.css
let map = null,
  cluster = null,
  markers = {},
  mapFitted = false;

function setUpMap() {
  if (typeof L === "undefined") {
    $("map").innerHTML =
      `<p class="map-error">The map couldn’t load. Check your connection and refresh.</p>`;
    return;
  }
  map = L.map("map").setView([41, -112], 5);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 18,
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  }).addTo(map);
  cluster = L.markerClusterGroup
    ? L.markerClusterGroup({
        showCoverageOnHover: false,
        maxClusterRadius: 36,
        chunkedLoading: true,
      })
    : L.layerGroup();
  map.addLayer(cluster);
  for (const place of DATA.places) {
    const marker = L.marker([place.lat, place.lon], {
      icon: L.divIcon({
        className: "place-marker",
        html: placeBadge(place),
        iconSize: [MARKER_SIZE, MARKER_SIZE],
        popupAnchor: [0, -MARKER_SIZE / 2],
        tooltipAnchor: [MARKER_SIZE / 2, 0],
      }),
    });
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
        ? `<span class="popup-cite">${esc(guides[entry.guide].short_title)}, ${esc(guides[entry.guide].year)}${entry.page ? " <span class=sep>·</span> " + esc(pageRef(entry.page)) : ""}</span>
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
  const sel = $(id);
  for (const [value, text] of pairs) {
    sel.add(new Option(text, value));
  }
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
  const kindStarted = (k) => DATA.guides.some((g) => g.kind === k && guideStarted(g.id));
  fillSelect(
    "f-kind",
    kindsInUse().map((k) => [k, kindStarted(k) ? k : `${k} (coming soon)`]),
  );
  fillSelect(
    "f-guide",
    DATA.guides.map((g) => [
      g.id,
      `${g.short_title} (${g.year})${guideStarted(g.id) ? "" : " (coming soon)"}`,
    ]),
  );
  for (const sel of [$("f-kind"), $("f-guide")]) {
    for (const o of sel.options) {
      if (o.text.endsWith("(coming soon)")) {
        o.disabled = true;
      }
    }
  }
  // Search hints: three real places with a passage, picked at random each visit.
  const towns = DATA.places.filter((p) => p.category === "town" && p.entries.some(hasPassage));
  const hints = [];
  while (towns.length && hints.length < 3) {
    hints.push(towns.splice(Math.floor(Math.random() * towns.length), 1)[0].name);
  }
  if (hints.length) {
    $("search").placeholder = hints.join(", ") + "…";
  }
  fillSelect("f-status", Object.entries(STATUS_LABELS));
  fillSelect(
    "f-tag",
    [...new Set(DATA.places.flatMap((p) => p.tags))].sort().map((t) => [t, label(t)]),
  );
  const decades = [
    ...new Set(DATA.guides.map((g) => Math.floor(+g.year / 10) * 10).filter(Boolean)),
  ].sort();
  fillSelect(
    "f-era",
    decades.map((d) => [String(d), `${d}s`]),
  );
  // Typing waits for a short pause before redrawing, so long lists don't lag behind the keys.
  let typing;
  $("search").addEventListener("input", () => {
    clearTimeout(typing);
    typing = setTimeout(applyFilters, 150);
  });
  for (const id of [
    "f-kind",
    "f-guide",
    "f-status",
    "f-tag",
    "f-era",
    "f-illus",
    "f-visited",
    "f-empty",
  ]) {
    $(id).addEventListener("input", applyFilters);
  }
  $("clear").addEventListener("click", () => {
    for (const id of ["search", "f-kind", "f-guide", "f-status", "f-tag", "f-era"]) {
      $(id).value = "";
    }
    $("f-illus").checked = $("f-visited").checked = $("f-empty").checked = false;
    clearCategoryButtons();
    applyFilters();
  });
  $("list").addEventListener("click", (ev) => {
    const b = ev.target.closest("button[data-id]");
    if (b) {
      showOnMap(b.dataset.id);
    }
  });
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
  const shown = DATA.places.filter(matches).sort((a, b) => a.name.localeCompare(b.name));
  if (cluster) {
    // Only touch the markers that change, and in bulk: redrawing thousands one by one is slow.
    const want = new Set(shown.map((p) => markers[p.id]));
    const drop = [...onMap].filter((m) => !want.has(m));
    const add = [...want].filter((m) => !onMap.has(m));
    if (cluster.removeLayers) {
      cluster.removeLayers(drop);
      cluster.addLayers(add);
    } else {
      drop.forEach((m) => cluster.removeLayer(m));
      add.forEach((m) => cluster.addLayer(m));
    }
    onMap = want;
  }
  // Say how many of the folded-away filters are in use, so a hidden filter is never a surprise.
  const hiddenOn =
    ["f-status", "f-tag", "f-era"].filter((id) => $(id).value).length +
    ["f-illus", "f-visited", "f-empty"].filter((id) => $(id).checked).length;
  $("more-count").textContent = hiddenOn ? `(${hiddenOn} on)` : "";
  const nGuides = new Set(shown.flatMap(placeGuides)).size;
  // "42 places with passages · 16 mentioned by name · 1 book"
  const withPassage = shown.filter((p) => p.entries.some(hasPassage)).length;
  const named = shown.filter((p) => p.entries.length && !p.entries.some(hasPassage)).length;
  const none = shown.filter((p) => !p.entries.length).length;
  $("count").innerHTML = [
    named || none ? `${withPassage} with passages` : plural(withPassage, "place"),
    named ? `${named} mentioned by name` : "",
    none ? `${none} with no entries yet` : "",
    plural(nGuides, "book"),
  ]
    .filter(Boolean)
    .join(" <span class=sep>·</span> ");
  $("list").innerHTML =
    shown
      .map(
        (place) => `<li><button type="button" data-id="${esc(place.id)}">
      <span class="name">${placeBadge(place)}${esc(place.name)}${newBadge(place)}</span>
      ${place.parent ? `<span class="meta">${esc(inParent(place))}</span>` : ""}
      <span class="meta">${place.entries.length ? citeAll(place) : "No guide entries yet"}</span>
    </button></li>`,
      )
      .join("") || `<li class="empty">No places match. Try clearing a filter.</li>`;
}

function showOnMap(id) {
  const m = markers[id];
  if (!m || !map) {
    return;
  }
  if (location.hash.replace(/\?.*/, "") !== "#/") {
    location.hash = "#/?place=" + id;
    return;
  }
  const open = () => {
    map.setView(m.getLatLng(), Math.max(map.getZoom(), 8));
    m.openPopup();
  };
  if (cluster.zoomToShowLayer && cluster.hasLayer(m)) {
    cluster.zoomToShowLayer(m, open);
  } else {
    open();
  }
  if (window.innerWidth < 760) {
    $("map").scrollIntoView({ behavior: "smooth", block: "start" });
  }
}

function showMap(params) {
  $("map-page").hidden = false;
  $("page").innerHTML = "";
  if (!map) {
    return;
  }
  map.invalidateSize();
  if (params.get("guide") && guides[params.get("guide")]) {
    for (const id of ["search", "f-kind", "f-status", "f-tag", "f-era"]) {
      $(id).value = "";
    }
    $("f-illus").checked = $("f-visited").checked = false;
    clearCategoryButtons();
    $("f-guide").value = params.get("guide");
    applyFilters();
  }
  if (!mapFitted) {
    const pts = DATA.places.map((p) => [p.lat, p.lon]);
    if (pts.length === 1) {
      map.setView(pts[0], 8);
    } else if (pts.length) {
      map.fitBounds(L.latLngBounds(pts).pad(0.2));
    }
    mapFitted = true;
  }
  const visible = DATA.places.filter(matches);
  if (params.get("guide") && visible.length) {
    map.fitBounds(L.latLngBounds(visible.map((p) => [p.lat, p.lon])).pad(0.2), { maxZoom: 9 });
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
  return `<section class="panel read-more"><h2>Read more</h2><ul>${items.map((h) => `<li>${h}</li>`).join("")}</ul></section>`;
}

function crumbs(...parts) {
  return `<nav class="crumbs" aria-label="Breadcrumb">${parts.map(([text, href]) => (href ? `<a href="${esc(href)}">${esc(text)}</a>` : `<span>${esc(text)}</span>`)).join(" › ")}</nav>`;
}

// Adds a place's passages and today's notes (from places/<id>.json) to the map data.
function loadPlaceDetails(id) {
  return fetch(`places/${encodeURIComponent(id)}.json?v=${DATA.version || ""}`)
    .then((r) => {
      if (!r.ok) {
        throw new Error(`places/${id}.json: ${r.status}`);
      }
      return r.json();
    })
    .then((d) => {
      // The site was updated since this page loaded: the entries may no longer line up.
      if (d.version !== DATA.version) {
        throw new Error("stale");
      }
      const p = places[id];
      p.notes_html = d.notes_html;
      p.entries.forEach((e, i) => Object.assign(e, d.entries[i]));
      p.loaded = true;
    });
}

function placePage(id) {
  const p = places[id];
  if (!p) {
    return notFound("No place with that name yet.");
  }
  const others = new Set([...p.former_names, ...p.entries.map((e) => e.name_in_guide)]);
  others.delete(p.name);
  const illus = illustrationsFor(id).filter((it) => it.src); // only ones with a picture
  const first = p.entries[0];
  const groups = byGuide(p);
  const kids = childrenOf(id);

  // One passage: its label (when a guide has several), fact box, picture, quote and source.
  const entryBlock = (e, several) => {
    const g = guides[e.guide];
    const pages = pageRef(e.page);
    const facts = e.facts.length
      ? `<div class="facts-box"><p class="facts-head">From the ${esc(g.year)} guide</p>${e.facts.map((f) => `<p>${esc(f)}</p>`).join("")}</div>`
      : "";
    const pic = !e.illustration
      ? ""
      : e.image
        ? `<figure class="entry-illus">${zoomable({ src: e.image, title: e.illustration, guide: e.guide, page: e.page, place: p.id })}<figcaption>${esc(e.illustration)}</figcaption></figure>`
        : `<p class="entry-illus-note">Shown in an illustration: “${esc(e.illustration)}”</p>`;
    const more = `Read the full passage${pages ? ` (${pages})` : ""} ▾`;
    const quote = e.mention
      ? `<p class="mention">Mentioned by name only${e.summary ? `: ${esc(e.summary)}` : "."}</p>`
      : !e.quote_html
        ? e.has_text
          ? `<p class="meta">This passage didn’t load. Try reloading the page.</p>`
          : ""
        : e.excerpt_html
          ? `<blockquote class="quote"><div class="excerpt">${e.excerpt_html}</div><div class="full" hidden>${e.quote_html}</div></blockquote>
           <p class="more"><button type="button" class="btn" data-passage data-more="${esc(more)}" aria-expanded="false">${esc(more)}</button></p>`
          : `<blockquote class="quote">${e.quote_html}</blockquote>`;
    return `<div class="entry">
      ${several ? `<h3 class="entry-label">${[pages, e.section].filter(Boolean).map(esc).join('<span class="sep">·</span>')}</h3>` : ""}
      ${facts}${pic}${quote}
      <p class="source">${esc(g.author)}, <a href="#/guide/${esc(g.id)}"><i>${esc(g.short_title)}</i></a> (${esc(g.year)})${e.page ? ", " + esc(pageRef(e.page)) : ""}${e.section ? " <span class=sep>·</span> " + esc(e.section) : ""}${e.name_in_guide !== p.name ? ` <span class=sep>·</span> as “${esc(e.name_in_guide)}”` : ""}${g.scan_url ? ` <span class=sep>·</span> ${scanLink(g, e.page)}` : ""}</p>
    </div>`;
  };

  // One section per guide; the first is open.
  const guideSection = ({ g, es }, i) => {
    const several = es.length > 1;
    const meta = [`${surname(g.author)}, ${g.year}`, pagesText(es), several ? "" : es[0].section]
      .filter(Boolean)
      .map(esc)
      .join(" <span class=sep>·</span> ");
    return `<details class="panel guide-section"${i === 0 ? " open" : ""}>
      <summary><span class="gs-title"><i>${esc(g.short_title)}</i></span> <span class="gs-meta">${meta}</span></summary>
      <div class="gs-body">${es.map((e) => entryBlock(e, several)).join("")}</div>
    </details>`;
  };

  // Next and previous place in the same guide, by page.
  let pager = "";
  if (first) {
    const g = guides[first.guide];
    const inGuide = DATA.places
      .flatMap((q) =>
        q.entries
          .filter((e) => e.guide === g.id)
          .slice(0, 1) // a place with several entries is listed once, at its first page
          .map((e) => ({ q, page: firstNum(e.page) })),
      )
      .sort((a, b) => a.page - b.page || a.q.name.localeCompare(b.q.name));
    const i = inGuide.findIndex((x) => x.q.id === id);
    const prev = inGuide[i - 1],
      next = inGuide[i + 1];
    if (prev || next) {
      pager = `<nav class="pager" aria-label="In ${esc(g.short_title)}">
        ${prev ? `<a href="#/place/${esc(prev.q.id)}">← ${esc(prev.q.name)}</a>` : "<span></span>"}
        <span class="meta">In <i>${esc(g.short_title)}</i></span>
        ${next ? `<a href="#/place/${esc(next.q.id)}">${esc(next.q.name)} →</a>` : "<span></span>"}
      </nav>`;
    }
  }

  const lat = p.lat.toFixed(4),
    lon = p.lon.toFixed(4);
  const q = encodeURIComponent(p.name);
  return `
    ${crumbs(["Map", "#/"], ...(p.regions.length === 1 ? [[p.region, "#/places"]] : []), ...ancestors(p).map((a) => [a.name, "#/place/" + a.id]), [p.name])}
    <h1>${esc(p.name)}</h1>
    <p class="meta-line">${[label(p.category), p.region, coordText(p)].filter(Boolean).map(esc).join(" <span class=sep>·</span> ")}
      <span class=sep>·</span> <a href="#/?place=${esc(p.id)}">Show on map</a> <span class=sep>·</span> <a href="#/place/${esc(p.id)}/get-there">Get there</a>
      ${p.parent ? `<br>In <a href="#/place/${esc(p.parent)}">${esc(places[p.parent].name)}</a>` : ""}
      ${others.size ? `<br>Also called: ${esc([...others].join(", "))}` : ""}</p>

    <div class="place-grid">
      <div class="place-main">
        ${groups.length > 1 ? `<p class="guide-count">In ${groups.length} guides</p>` : ""}
        ${groups.length ? groups.map(guideSection).join("") : `<section class="panel"><p class="meta">No guide entries yet.</p></section>`}
        ${illus.length ? `<section class="illus-row">${illus.map((it) => figure(it)).join("")}</section>` : ""}
        ${
          kids.length
            ? `<section class="panel"><h2>Places in ${esc(p.name)}</h2>
          <ul class="sub-places">${kids.map((child) => `<li>${placeBadge(child)}<a href="#/place/${esc(child.id)}">${esc(child.name)}</a>${child.entries.length ? ` <span class="meta">${citeAll(child)}</span>` : ""}</li>`).join("")}</ul>
        </section>`
            : ""
        }
        ${readMore(p.read_more)}
        ${pager}
      </div>
      <div class="place-side">
        <section class="panel today">
          ${p.photos.length ? p.photos.map((ph) => `<figure class="photo"><img src="${esc(ph.src)}" alt="${esc(ph.caption || p.name)}" loading="lazy">${ph.caption ? `<figcaption>${esc(ph.caption)}</figcaption>` : ""}</figure>`).join("") : ""}
          <h2>Back over the range: today</h2>
          <p class="badges">${statusBadge(p)} ${visitedBadge(p)}</p>
          ${p.status_summary ? `<p>${esc(p.status_summary)}</p>` : ""}
          ${p.status_source ? `<p class="meta status-source">Source: ${esc(p.status_source)}</p>` : ""}
          ${p.notes_html || ""}
          ${p.tags.length ? `<p class="tags">${p.tags.map((t) => `<span class="tag">${esc(t)}</span>`).join(" ")}</p>` : ""}
        </section>
        <section class="panel" id="get-there">
          <h2>Get there</h2>
          <p class="meta">${lat}, ${lon}${p.coords_source ? " <span class=sep>·</span> " + esc(p.coords_source) : ""}${p.precision !== "exact" ? ` <span class=sep>·</span> <span class="approx">${esc(p.precision)} location</span>` : ""}</p>
          <p class="buttons">
            <a class="btn" href="https://www.google.com/maps/search/?api=1&query=${lat},${lon}" target="_blank" rel="noopener">Google Maps ↗</a>
            <a class="btn" href="https://maps.apple.com/?ll=${lat},${lon}&q=${q}" target="_blank" rel="noopener">Apple Maps ↗</a>
            <a class="btn" href="https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=13/${lat}/${lon}" target="_blank" rel="noopener">OpenStreetMap ↗</a>
            <button type="button" class="btn" data-copy="${lat}, ${lon}">Copy coordinates</button>
          </p>
          <p class="disclaimer">Locations come from old guidebooks and may be approximate. Some places are on private land, closed, unsafe or no longer there. This site does not know the current state of any place and takes no responsibility for visits. <a href="#/about/visiting-these-places">More</a>.</p>
        </section>
      </div>
    </div>`;
}

const FIRST_ROWS = 150;
let laterRows = [];
function addLaterRows() {
  const body = document.querySelector("#places-table tbody");
  if (!body || !laterRows.length) {
    return;
  }
  const q = ($("places-search")?.value || "").trim().toLowerCase();
  body.insertAdjacentHTML("beforeend", laterRows.splice(0, 400).join(""));
  if (q) {
    for (const tr of body.rows) {
      tr.hidden = !tr.dataset.names.includes(q);
    }
  }
  if (laterRows.length) {
    setTimeout(addLaterRows, 0);
  }
}
function placesPage() {
  // A to Z, with each place's sub-places right under it, indented.
  const sorted = [];
  const add = (q, depth) => {
    sorted.push({ ...q, depth });
    for (const k of childrenOf(q.id)) {
      if (depth < 50) {
        add(k, depth + 1);
      }
    }
  };
  for (const q of DATA.places
    .filter((q) => !q.parent || !places[q.parent])
    .sort((a, b) => a.name.localeCompare(b.name))) {
    add(q, 0);
  }
  const rows = sorted.map(
    (
      p,
    ) => `<tr data-names="${esc([p.name, p.region, ...p.former_names, ...p.entries.map((e) => e.name_in_guide), ...ancestors(p).map((x) => x.name)].join(" ").toLowerCase())}">
        <td${p.depth ? ` class="sub" style="padding-left:${0.6 + 1.2 * p.depth}em"` : ""}>${p.depth ? '<span class="sub-mark" aria-hidden="true">↳ </span>' : ""}${placeBadge(p)}<a href="#/place/${esc(p.id)}">${esc(p.name)}</a>${newBadge(p)}${p.visited ? ' <span class="visited small">Visited</span>' : ""}</td>
        <td>${esc(p.region)}</td>
        <td>${p.entries.length ? citeAll(p, "<br>") : '<span class="meta">None yet</span>'}</td>
        <td>${statusBadge(p)}</td></tr>`,
  );
  // Draw the first rows now and the rest just after, so a long list opens quickly.
  laterRows = rows.slice(FIRST_ROWS);
  if (laterRows.length) {
    setTimeout(addLaterRows, 0);
  }
  return `
    <h1>Places</h1>
    <p class="lede">Every place on the map, A to Z, with places inside a town listed under it. ${plural(sorted.length, "place")} so far.</p>
    <label class="field narrow">Search <input type="search" id="places-search" placeholder="Name, then or now"></label>
    <table class="table" id="places-table">
      <thead><tr><th>Place</th><th>Region</th><th>In the guides</th><th>Today</th></tr></thead>
      <tbody>${rows.slice(0, FIRST_ROWS).join("")}</tbody>
    </table>
    ${sorted.length ? "" : underConstruction("Places are being added.")}`;
}

function guidesPage() {
  const byKind = {};
  for (const g of DATA.guides) {
    (byKind[g.kind] ||= []).push(g);
  }
  return `
    <h1>Guides</h1>
    <p class="lede">The books on the map, by kind. Each guide is in the US public domain and links to a full scan.</p>
    ${kindsInUse()
      .map(
        (k) => `
      <section class="panel">
        <h2>${esc(k)}</h2>
        <ul class="guide-list">${byKind[k]
          .sort((a, b) => a.year - b.year)
          .map(
            (g) => `<li>
          ${dot(guideColor(g))}<a href="#/guide/${esc(g.id)}"><i>${esc(g.short_title)}</i></a>, ${esc(g.author)}, ${esc(g.year)}
          <span class="meta"> <span class=sep>·</span> ${guideStarted(g.id) ? plural(placesIn(g.id).length, "place") : "Coming soon"}${g.covers ? " <span class=sep>·</span> " + esc(g.covers) : ""}</span></li>`,
          )
          .join("")}</ul>
      </section>`,
      )
      .join("")}`;
}

// Each place in a guide once, at its first page; 'rest' holds any later entries.
function placesIn(gid) {
  return DATA.places
    .map((p) => {
      const [e, ...rest] = p.entries.filter((x) => x.guide === gid);
      return e && { p, e, rest };
    })
    .filter(Boolean)
    .sort((a, b) => firstNum(a.e.page) - firstNum(b.e.page) || a.p.name.localeCompare(b.p.name));
}

function guidePage(id) {
  const g = guides[id];
  if (!g) {
    return notFound("No guide with that id.");
  }
  const subtitle = g.title.startsWith(g.short_title)
    ? g.title.slice(g.short_title.length).replace(/^[:.\s]+/, "")
    : g.title;
  const list = placesIn(id);
  const shared = [
    ...new Set(
      DATA.illustrations.flatMap((c) => c.items.filter((it) => it.guide === id).map(() => c.id)),
    ),
  ].map((cid) => collections[cid]);
  return `
    ${crumbs(["Guides", "#/guides"], [g.kind, "#/guides"], [g.short_title])}
    <div class="guide-head">
      ${g.cover ? `<img class="cover" src="${esc(g.cover)}" alt="Cover of ${esc(g.short_title)}">` : `<div class="cover">${dot(guideColor(g))}<span>${esc(g.kind)}</span></div>`}
      <div>
        <h1><i>${esc(g.short_title)}</i></h1>
        ${subtitle ? `<p class="subtitle">${esc(subtitle)}</p>` : ""}
        <p class="meta-line">${[g.author, g.publisher, g.year && `${g.year} edition`, g.first_published && g.first_published !== g.year ? `first published ${g.first_published}` : ""].filter(Boolean).map(esc).join(" <span class=sep>·</span> ")}</p>
        <p class="buttons">
          ${g.scan_url ? `<a class="btn" href="${esc(g.scan_url)}" target="_blank" rel="noopener">Read it on the Internet Archive ↗</a>` : `<span class="btn disabled">Scan link coming soon</span>`}
          ${g.hathitrust_url ? `<a class="btn" href="${esc(g.hathitrust_url)}" target="_blank" rel="noopener">HathiTrust ↗</a>` : ""}
          <a class="btn" href="#/?guide=${esc(g.id)}">Show its places on the map</a>
        </p>
        ${g.summary_html}
      </div>
    </div>
    <div class="two-col">
      <section class="panel">
        <h2>Places in this book, in page order</h2>
        ${list.length ? `<ol class="page-order">${list.map(({ p, e, rest }) => `<li><a href="#/place/${esc(p.id)}">${esc(p.name)}</a> <span class="meta">${esc(pageRef(e.page))}${rest.length ? `, also ${esc(pagesText(rest))}` : ""}${!e.has_text && e.illustration ? " (illustration)" : ""}${e.mention ? " (mentioned by name)" : ""}</span></li>`).join("")}</ol>` : underConstruction("Not started yet.")}
      </section>
      <div>
      <section class="panel">
        <h2>At a glance</h2>
        <dl class="glance">
          <dt>Kind of book</dt><dd>${esc(g.kind)}</dd>
          ${g.covers ? `<dt>Covers</dt><dd>${esc(g.covers)}</dd>` : ""}
          <dt>Transcribed so far</dt><dd>${esc(coverage(g))}</dd>
          <dt>Places on the map</dt><dd>${list.length}</dd>
          <dt>Map color</dt><dd>${dot(guideColor(g))}${esc(guideColor(g))}</dd>
          ${shared.length ? `<dt>Illustrations</dt><dd>${shared.map((c) => `<a href="#/illustrations/${esc(c.id)}">${esc(c.title)}</a>`).join(", ")}</dd>` : ""}
        </dl>
      </section>
      ${readMore(g.read_more)}
      </div>
    </div>`;
}

function comparePage(params) {
  const a = guides[params.get("a")] ? params.get("a") : DATA.guides[0]?.id;
  const b =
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
        .filter((p) => p.entries.length && p.regions.length === 1)
        .map((p) => p.regions[0]),
    ),
  ].sort();
  const tags = [...new Set(DATA.places.flatMap((p) => p.tags))].sort();
  const opt = (v, text, cur) =>
    `<option value="${esc(v)}"${v === cur ? " selected" : ""}>${esc(text)}</option>`;
  const gOpt = (cur) =>
    DATA.guides
      .map((g) => opt(g.id, `${surname(g.author)}, ${g.short_title} (${g.year})`, cur))
      .join("");

  const inA = (p) => p.entries.some((e) => e.guide === a);
  const inB = (p) => b === "today" || p.entries.some((e) => e.guide === b);
  const rows = DATA.places
    .filter((p) => (b === "today" ? inA(p) : inA(p) || inB(p)))
    .filter((p) => (!region || p.regions.includes(region)) && (!tag || p.tags.includes(tag)))
    .sort(
      (x, y) =>
        firstNum(x.entries.find((e) => e.guide === a)?.page ?? 1e9) -
          firstNum(y.entries.find((e) => e.guide === a)?.page ?? 1e9) ||
        x.name.localeCompare(y.name),
    );

  const count = (statuses) => rows.filter((p) => statuses.includes(p.status)).length;
  const cell = (p, gid) => {
    const e = p.entries.find((x) => x.guide === gid);
    return e
      ? `${e.mention && !e.summary ? `<span class="meta">Mentioned by name</span>` : `<q>${esc(snippet(e, 140))}</q>`} <span class="meta">${esc(pagesText(p.entries.filter((x) => x.guide === gid)))}</span>`
      : guides[gid].complete
        ? `<span class="meta">Not in this guide</span>`
        : `<span class="meta" title="Not found in the pages entered so far">—</span>`;
  };
  const colHead = (g) =>
    `${esc(surname(g.author))}, ${esc(g.year)}<br><span class="th-note">Transcribed: ${esc(coverage(g))}</span>`;
  const today = (p) => `${statusBadge(p)} ${p.status_summary ? esc(p.status_summary) : ""}`;
  const gA = guides[a];
  const rowsA = rows.filter(inA);
  const pages = rowsA
    .map((p) => p.entries.find((e) => e.guide === a))
    .filter(Boolean)
    .map((e) => firstNum(e.page))
    .filter(Boolean);

  return `
    <h1>Then and now</h1>
    <p class="lede">Line the guides up against each other and against today. Every row links to the full entry.</p>
    <form class="compare-form" id="compare-form">
      <label class="field">Compare <select name="a">${gOpt(a)}</select></label>
      <label class="field">with <select name="b">${opt("today", "Today", b)}${gOpt(b)}</select></label>
      <label class="field">Places <select name="region">${opt("", "Everywhere", region)}${regions.map((r) => opt(r, r, region)).join("")}</select></label>
      <label class="field">Theme <select name="tag">${opt("", "Any theme", tag)}${tags.map((t) => opt(t, label(t), tag)).join("")}</select></label>
    </form>
    ${
      gA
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
        <p>${plural(rowsA.length, "place")}${pages.length ? ` <span class=sep>·</span> ${esc(pageRef(Math.min(...pages) === Math.max(...pages) ? String(pages[0]) : `${Math.min(...pages)}-${Math.max(...pages)}`))}` : ""} <span class=sep>·</span> <i>${esc(gA.short_title)}</i>, ${esc(gA.year)}</p>
        <p class="meta">Counts come straight from the entries; nothing here is written by hand.</p>
      </section>
    </div>
    <table class="table compare-table">
      <thead><tr><th>Place</th><th>${colHead(gA)}</th><th>${b === "today" ? "Today" : colHead(guides[b])}</th></tr></thead>
      <tbody>${
        rows
          .map(
            (p) =>
              `<tr><td><a href="#/place/${esc(p.id)}">${esc(p.name)}</a></td><td>${cell(p, a)}</td><td>${b === "today" ? today(p) : cell(p, b)}</td></tr>`,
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
function collectionSource(c) {
  if (!c.source) {
    return "";
  }
  const g = c.kind === "book" && guides[c.guide];
  return g ? `<a href="#/guide/${esc(g.id)}">${esc(c.source)}</a>` : esc(c.source);
}

function collectionCard(c) {
  const first = c.items.find((it) => it.src) || {};
  const picture = c.cover_thumb || c.cover || first.thumb || first.src;
  return `
      <a class="card" href="#/illustrations/${esc(c.id)}">
        ${picture ? `<img src="${esc(picture)}" alt="" loading="lazy">` : `<div class="img-missing">Image coming soon</div>`}
        <h2>${esc(c.title)}</h2>
        <p class="meta">${[c.items.length ? plural(c.items.length, "item") : "Coming soon", esc(c.source), esc(c.dates)].filter(Boolean).join(" <span class=sep>·</span> ")}</p>
      </a>`;
}

function illustrationsPage() {
  const groups = COLLECTION_KINDS.map(([kind, heading]) => ({
    heading,
    collections: DATA.illustrations.filter((c) => c.kind === kind),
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

function collectionPage(id) {
  const c = collections[id];
  if (!c) {
    return notFound("No collection with that id.");
  }
  const books = DATA.guides.filter((g) => c.items.some((it) => it.guide === g.id));
  return `
    ${crumbs(["Illustrations", "#/illustrations"], [c.title])}
    <div class="collection-head${c.cover ? " with-cover" : ""}">
      <div>
        <h1>${esc(c.title)}</h1>
        ${c.intro_html}
        <p class="meta-line">${[collectionSource(c), c.gathers?.signed?.length ? `Signed ${c.gathers.signed.map(esc).join(" or ")}` : "", c.gathers?.stamped?.length ? `Stamped ${c.gathers.stamped.map(esc).join(" or ")}` : "", esc(c.dates)].filter(Boolean).join(" <span class=sep>·</span> ")}</p>
      </div>
      ${c.cover ? `<img class="collection-cover" src="${esc(c.cover)}" alt="">` : ""}
    </div>
    <section class="panel">
      <h2>The illustrations</h2>
      ${
        c.items.length
          ? `<p class="meta">Click or tap a picture to see it larger.</p>
             <div class="illus-grid">${c.items.map((it) => figure(it)).join("")}</div>`
          : underConstruction("Coming soon.")
      }
    </section>
    ${
      books.length
        ? `<section class="panel"><h2>Books that use them</h2>
      <table class="table"><thead><tr><th>Book</th><th>Year</th><th>Publisher</th><th>Illustrations</th></tr></thead>
      <tbody>${books.map((g) => `<tr><td><a href="#/guide/${esc(g.id)}"><i>${esc(g.short_title)}</i></a>, ${esc(g.author)}</td><td>${esc(g.year)}</td><td>${esc(g.publisher)}</td><td>${c.items.filter((it) => it.guide === g.id).length}</td></tr>`).join("")}</tbody></table>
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
      ? `<nav class="side-menu" aria-label="On this page"><ul>${heads.map((h) => `<li><a href="#/${name}/${esc(h.id)}">${esc(h.textContent)}</a></li>`).join("")}</ul></nav>`
      : "";
  return `<div class="text-page${side ? " with-side" : ""}">${side}<article class="prose">${html}</article></div>`;
}

function notFound(msg = "") {
  return `<h1>Not found</h1><p>${esc(msg)} <a href="#/">Back to the map</a>.</p>`;
}

// ---- Router -------------------------------------------------------------------------

let shownBase = null; // the page now drawn, without ?view=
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

  for (const a of document.querySelectorAll(".main-nav a")) {
    const nav = a.dataset.nav;
    const on =
      (nav === "map" && !section) ||
      nav === section ||
      (nav === "places" && section === "place") ||
      (nav === "guides" && section === "guide");
    if (on) {
      a.setAttribute("aria-current", "page");
    } else {
      a.removeAttribute("aria-current");
    }
  }

  if (!section) {
    document.title = "Back Over the Range";
    showMap(params);
    return;
  }

  $("map-page").hidden = true;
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
          .catch((err) => {
            places[id].loaded = err.message === "stale" ? "stale" : "failed";
            console.error(err);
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
      html = guidesPage();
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
      html = id ? collectionPage(id) : illustrationsPage();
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

  // Jump to a section (#/about/contact, #/place/x/get-there) or to the top.
  const target = section === "place" ? sub : id;
  const el = target && $(target);
  if (el && section !== "illustrations") {
    el.scrollIntoView({ block: "start" });
  } else {
    window.scrollTo(0, 0);
  }
  shownBase = base;
  showZoom(view);
}

// Page interactions that need JavaScript.
document.addEventListener("click", (ev) => {
  if (ev.target.closest(".skip")) {
    // Jump to the content without changing the address (the router owns the #).
    ev.preventDefault();
    $("view").focus();
    return;
  }
  const zoom = ev.target.closest("[data-zoom]");
  if (zoom) {
    openZoom(Number(zoom.dataset.zoom));
    return;
  }
  const toggle = ev.target.closest("[data-passage]");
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
  const copy = ev.target.closest("[data-copy]");
  if (copy) {
    const text = copy.dataset.copy;
    const done = () => {
      copy.textContent = "Copied!";
      setTimeout(() => (copy.textContent = "Copy coordinates"), 1600);
    };
    if (navigator.clipboard) {
      navigator.clipboard.writeText(text).then(done, () => prompt("Copy these coordinates:", text));
    } else {
      prompt("Copy these coordinates:", text);
    }
  }
});
document.addEventListener("input", (ev) => {
  if (ev.target.id === "places-search") {
    const q = ev.target.value.trim().toLowerCase();
    for (const tr of document.querySelectorAll("#places-table tbody tr")) {
      tr.hidden = q && !tr.dataset.names.includes(q);
    }
  }
});
document.addEventListener("change", (ev) => {
  const form = ev.target.closest("#compare-form");
  if (form) {
    location.hash = "#/compare?" + new URLSearchParams(new FormData(form)).toString();
  }
});

const MARQUEE_SPEED = 50; // pixels per second

// ---- Header, marquee and footer ---------------------------------------------------

function showFrame(data) {
  const s = data.site || {};
  if (s.tagline) {
    $("tagline").textContent = s.tagline;
  }
  if (s.intro) {
    $("intro").textContent = s.intro;
    $("intro").hidden = false;
  }
  $("marquee-pause").addEventListener("click", (ev) => {
    const paused = $("marquee").classList.toggle("paused");
    ev.currentTarget.setAttribute("aria-pressed", String(paused));
    ev.currentTarget.firstElementChild.textContent = paused ? "▶" : "⏸";
    ev.currentTarget.lastElementChild.textContent = paused
      ? "Play the scrolling text"
      : "Pause the scrolling text";
  });
  if (s.marquee && s.marquee.length) {
    // The text is repeated to fill the screen twice over, then slid left by
    // exactly half, so it loops without a gap. CSS does the moving, which is
    // smoother than the old <marquee> tag.
    const text = "★ " + s.marquee.join(" ★ ") + "\u00a0"; // the next copy supplies the closing ★
    const track = $("marquee-track");
    $("marquee").hidden = false;
    const fill = () => {
      track.innerHTML = `<span>${esc(text)}</span>`;
      const w = track.firstElementChild.offsetWidth || 1;
      const copies = Math.max(1, Math.ceil(window.innerWidth / w));
      const half = Array.from(
        { length: copies },
        (_, i) => `<span${i ? ' aria-hidden="true"' : ""}>${esc(text)}</span>`,
      ).join("");
      track.innerHTML = half + half.replace(/<span>/g, '<span aria-hidden="true">');
      $("marquee").style.setProperty("--marquee-time", `${(w * copies) / MARQUEE_SPEED}s`);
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
    $("updated").innerHTML = " <span class=sep>·</span> Last updated " + fmtDate(data.updated);
  }

  const code = s.goatcounter;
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
    .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
    .then((res) => {
      const digits = String(res.count || "").replace(/\D/g, "");
      if (!digits) {
        return;
      }
      $("visitor-digits").innerHTML = digits
        .padStart(6, "0")
        .split("")
        .map((c) => `<span>${c}</span>`)
        .join("");
      $("visitors").hidden = false;
    })
    .catch(() => {}); // the counter is decoration; never break the site over it
}

// ---- Start ----------------------------------------------------------------------------

fetch("data.json")
  .then((r) => r.json())
  .then((data) => {
    DATA = data;
    DATA.illustrations ||= [];
    DATA.pages ||= {};
    guides = Object.fromEntries(data.guides.map((g) => [g.id, g]));
    places = Object.fromEntries(data.places.map((p) => [p.id, p]));
    collections = Object.fromEntries(data.illustrations.map((c) => [c.id, c]));
    showFrame(data);
    setUpZoom();
    setUpMap();
    setUpFilters();
    renderKey();
    applyFilters();
    window.addEventListener("hashchange", route);
    route();
  })
  .catch((err) => {
    $("page").innerHTML =
      `<p class="panel">Could not load the data (${esc(err.message)}). If you opened index.html directly, run the local preview instead (see README).</p>`;
    console.error(err);
  });
