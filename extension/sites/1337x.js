"use strict";

// 1337x: torrents are hidden by the site's own XXX category, and games also by
// the name in their release title.

// The numbers in /sub/<number>/ links. Keep the XXX ones in step with 1337x.css.
const XXX_SUBS = new Set(["48", "49", "50", "51", "67"]); // 67: adult games.
const GAME_SUBS = new Set(["10"]); // PC games.

// The XXX category's own pages, in every way the site lists a category, and the
// movie library sorted by its "Erotic" genre.
const XXX_PAGE =
  /^\/(?:cat\/xxx|movie-lib-sort\/erotic|sub\/(?:48|49|50|51|67)|trending\/[dw]\/xxx|(?:popular|top-100)-xxx|(?:sort-)?category-search\/[^/]+\/xxx)(?:[/-]|$)/i;

// For other categories. NSFW_WORDS would hide ordinary films: "Unrated" cuts.
const CLEAR_WORDS = /\b(?:hentai|nsfw|onlyfans|pornhub)\b/i;

// Where the name ends in "Game-Name-v1-2-MULTi9-FitGirl-Repack".
const NAME_END =
  /-(?:v-?\d|build-\d|update-|(?:next-gen-)?hotfix|multi-?\d|\d+-dlcs?\b|incl-|fitgirl|dodi|elamigos|repack|gog(?:-|$)|early-access).*$/i;
const GROUP =
  /-(?:rune|tenoke|skidrow|codex|plaza|flt|reloaded|razor1911|empress|darksiders|tinyiso|simplex|hoodlum|cpy|p2p|kaos|doge|i-know|anomaly|unleashed|dinobytes|goldberg|prophet|chronos)$/i;
const EDITION =
  /-(?:(?:digital|deluxe|gold|ultimate|complete|definitive|premium|special|collectors?|collector-s|standard|enhanced|supporter|legend|goty|game-of-the-year)-)+(?:edition|bundle|collection|pack)$/i;

const ROMAN = ["ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x"]; // From 2.
// Must give the same result as nameKey in tools/update-igdb.mjs.
const nameKey = (name) =>
  name
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word !== "and")
    .map((word) => (ROMAN.includes(word) ? ROMAN.indexOf(word) + 2 : word))
    .join("");

// "House-Party-v1-0-7-2-DLCs-FitGirl-Repack" -> ["houseparty"]
function gameNames(release) {
  const name = release.replace(NAME_END, "").replace(GROUP, "");
  return [name, name.replace(EDITION, "")].map(nameKey);
}

// Titles are cut short on the page, but addresses have them in full.
const releaseOf = (path) => path.match(/^\/torrent\/\d+\/([^/]+)/)?.[1] ?? "";

function isBlockedTorrent(path, title, { isXxx, isGame }) {
  if (isXxx && filters.adult) return true;
  const release = releaseOf(path);
  const text = `${release.replaceAll("-", " ")} ${title}`;
  if (!isGame) return filters.adult && CLEAR_WORDS.test(text);
  return hasAdultWords(text) || gameNames(release).some((name) => blocked.has(name));
}

// The movie library and the pages of films list genres, one per <span>.
const isErotic = (element, genres) =>
  filters.adult &&
  [...element.querySelectorAll(genres)].some((genre) => genre.textContent.trim() === "Erotic");

function scan1337x() {
  for (const film of document.querySelectorAll(".library-box > ul > li")) {
    if (isErotic(film, ".category span")) film.classList.add(HIDDEN_CLASS);
  }
  const content = document.querySelector(".page-content");
  if (content && isErotic(content, ".torrent-detail .torrent-category span")) {
    content.classList.add(HIDDEN_CLASS);
  }

  for (const link of document.querySelectorAll('td a[href*="/torrent/"]')) {
    if (checkedLinks.has(link)) continue;
    checkedLinks.add(link);
    const row = link.closest("tr");
    const sub = row.querySelector('a[href*="/sub/"]')?.pathname.split("/")[2];
    const kind = { isXxx: XXX_SUBS.has(sub), isGame: GAME_SUBS.has(sub) };
    if (isBlockedTorrent(link.pathname, link.textContent, kind)) row.classList.add(HIDDEN_CLASS);
  }

  // A torrent's own page names its category in a list of details.
  const page = document.querySelector(".torrent-detail-page");
  if (!page) return;
  const category = [...page.querySelectorAll("ul.list li")]
    .map((item) => item.textContent.match(/^\s*Category\s+(\S+)/)?.[1])
    .find(Boolean);
  if (!category) return; // Not loaded yet.
  const title = page.querySelector("h1")?.textContent ?? "";
  const kind = { isXxx: category === "XXX", isGame: category === "Games" };
  if (isBlockedTorrent(location.pathname, title, kind)) page.classList.add(HIDDEN_CLASS);
}

let taggedSlugs = []; // From FitGirl's "Adult" tag, if that site was opened before.

const SITE = {
  home: "/home/",
  items: "main tbody tr, .library-box > ul > li",
  builtIn: BUILT_IN_NAMES,
  listsKey: "newNames",
  moreAdult: () => [...BUILT_IN_SLUGS, ...taggedSlugs].flatMap(gameNames),
  scan: scan1337x,

  async load() {
    taggedSlugs = (await browser.storage.local.get({ slugs: [] })).slugs;
  },

  isBlockedPage: () =>
    (filters.adult && XXX_PAGE.test(location.pathname)) ||
    document.querySelector(`:is(.page-content, .torrent-detail-page).${HIDDEN_CLASS}`),
};
