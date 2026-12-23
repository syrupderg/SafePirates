"use strict";

const REFRESH_MS = 6 * 60 * 60 * 1000;
const RETRY_MS = 30 * 60 * 1000;
const OFF_CLASS = "safe-pirates-off";
const ADULT_OFF_CLASS = "safe-pirates-adult-off";
const HIDDEN_CLASS = "safe-pirates-hidden";

// Whole words only, so "Bloodlust" or "Wanderlust" are left alone.
const NSFW_WORDS =
  /\b(?:hentai|nsfw|eroge|erotic\w*|porn\w*|sex|nud(?:e|ity)|lewd|milfs?|bdsm|succubus|nymphomaniac|uncensor\w*|unrated|adults?[ -]only)\b|\b18\+/i;

// Wrappers around one game in the grids and lists that carry no tags.
const ITEM_SELECTOR =
  ".swiper-slide, .widget-grid-view-image, .lcp_catlist li, .nav-links a";

const root = document.documentElement;
let lists = BUILT_IN_LISTS.lists;
let taggedSlugs = []; // From the site's own "Adult" tag.
let enabled = false; // Until the saved settings have loaded.
let filters = DEFAULT_FILTERS;
let region = DEFAULT_REGION;
let checkedLinks = new WeakSet(); // Skipped by later scans of the same page.
let blockedSlugs = new Set([...BUILT_IN_SLUGS, ...lists.adult]);

function applySettings() {
  root.classList.toggle(OFF_CLASS, !enabled);
  root.classList.toggle(ADULT_OFF_CLASS, !filters.adult);
  blockedSlugs = new Set(
    filters.adult ? [...BUILT_IN_SLUGS, ...lists.adult, ...taggedSlugs] : []
  );
  for (const name of ["sexual", "nudity", "gore"]) {
    if (filters[name]) lists[name].forEach((slug) => blockedSlugs.add(slug));
  }
  if (filters.mature) {
    for (const [slug, regions] of Object.entries(lists.mature)) {
      if (regions.split(" ").includes(region)) blockedSlugs.add(slug);
    }
  }
  for (const el of document.querySelectorAll(`.${HIDDEN_CLASS}`)) {
    el.classList.remove(HIDDEN_CLASS);
  }
  checkedLinks = new WeakSet();
  scan();
  redirectIfBlocked();
}

function slugOf(href) {
  let url;
  try {
    url = new URL(href, location.href);
  } catch {
    return null;
  }
  if (url.hostname !== location.hostname) return null;
  const parts = url.pathname.split("/").filter(Boolean);
  return parts.length === 1 ? parts[0].toLowerCase() : null;
}

const hasAdultWords = (text) => filters.adult && NSFW_WORDS.test(text);

function isBlockedLink(link) {
  const slug = slugOf(link.href);
  if (!slug) return false;
  if (blockedSlugs.has(slug)) return true;
  const alt = link.querySelector("img")?.alt ?? "";
  return hasAdultWords(`${link.textContent} ${link.title} ${alt}`);
}

function containerOf(link) {
  const item = link.closest(ITEM_SELECTOR);
  if (item) return item;
  if (link.closest(".entry-title")) return link.closest("article");
  // Updates pages: one collapsible box per game, linking to its "Repack page".
  if (/^\s*repack page\s*$/i.test(link.textContent)) {
    const box = link.closest(".su-spoiler");
    if (box) return box;
  }
  return link;
}

function scan() {
  if (filters.adult) {
    for (const article of document.querySelectorAll("article.tag-adult")) {
      article.classList.add(HIDDEN_CLASS);
    }
  }
  for (const link of document.querySelectorAll("a[href]")) {
    if (checkedLinks.has(link)) continue;
    checkedLinks.add(link);
    if (isBlockedLink(link)) containerOf(link).classList.add(HIDDEN_CLASS);
  }
  // "Upcoming repacks" is plain text, one "⇢ Title" span per game.
  for (const line of document.querySelectorAll(".entry-content span")) {
    if (/^\s*⇢/.test(line.textContent) && hasAdultWords(line.textContent)) {
      line.classList.add(HIDDEN_CLASS);
    }
  }
  // A game's own page has no link in its title.
  const single = document.querySelector("body.single article");
  if (single) {
    const title = single.querySelector(".entry-title")?.textContent ?? "";
    if (blockedSlugs.has(slugOf(location.href)) || hasAdultWords(title)) {
      single.classList.add(HIDDEN_CLASS);
    }
  }
}

// Leave pages with nothing else to show: a hidden game's own page, the Adult
// tag archive, or a listing where every post is hidden.
function redirectIfBlocked() {
  if (!enabled) return;
  const isHome = location.pathname === "/" && !location.search;
  if (isHome) return; // Never redirect the homepage to itself.

  let blocked =
    blockedSlugs.has(slugOf(location.href)) ||
    (filters.adult && location.pathname.startsWith("/tag/adult/"));
  if (!blocked && document.readyState !== "loading") {
    const articles = [...document.querySelectorAll("#content article")];
    blocked =
      articles.length > 0 &&
      articles.every((a) => a.classList.contains(HIDDEN_CLASS));
  }
  // replace() keeps the blocked page out of history, so Back still works.
  if (blocked) location.replace("/");
}

function countHidden() {
  const all = document.querySelectorAll(`.${HIDDEN_CLASS}`);
  return [...all].filter(
    (el) => !el.parentElement.closest(`.${HIDDEN_CLASS}`)
  ).length;
}

async function fetchTaggedSlugs() {
  const api = `${location.origin}/wp-json/wp/v2`;
  const get = async (path) => {
    const response = await fetch(`${api}/${path}`, { credentials: "omit" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response;
  };
  const [tag] = await (await get("tags?slug=adult&_fields=id")).json();
  if (!tag) throw new Error("adult tag not found");

  const slugs = [];
  for (let page = 1, pages = 1; page <= pages; page++) {
    const response = await get(
      `posts?tags=${tag.id}&per_page=100&page=${page}&_fields=link`
    );
    pages = Number(response.headers.get("X-WP-TotalPages")) || 1;
    for (const post of await response.json()) slugs.push(slugOf(post.link));
  }
  return slugs.filter(Boolean);
}

async function loadSettings() {
  const saved = await browser.storage.local.get({
    enabled: true,
    filters: {},
    region: DEFAULT_REGION,
    slugs: [],
    fetchedAt: 0,
    newLists: null,
  });
  enabled = saved.enabled;
  filters = { ...DEFAULT_FILTERS, ...saved.filters };
  region = saved.region;
  taggedSlugs = saved.slugs;
  // After an extension update, the built-in lists may be the newer ones.
  lists = saved.newLists?.date > BUILT_IN_LISTS.date ? saved.newLists.lists : BUILT_IN_LISTS.lists;
  applySettings();
  return saved.fetchedAt;
}

async function init() {
  const fetchedAt = await loadSettings();
  browser.runtime.sendMessage("refresh-data").catch(() => {});
  if (Date.now() - fetchedAt < REFRESH_MS) return;
  try {
    const slugs = await fetchTaggedSlugs();
    await browser.storage.local.set({ slugs, fetchedAt: Date.now() });
    taggedSlugs = slugs;
    applySettings();
  } catch (error) {
    console.warn("Safe Pirates: could not refresh the NSFW list.", error);
    // Wait a while before trying again, not just until the next page.
    await browser.storage.local.set({ fetchedAt: Date.now() - REFRESH_MS + RETRY_MS });
  }
}

browser.storage.onChanged.addListener((changes) => {
  if (changes.newLists) loadSettings();
  if (!changes.enabled && !changes.filters && !changes.region) return;
  if (changes.enabled) enabled = changes.enabled.newValue;
  if (changes.filters) filters = { ...DEFAULT_FILTERS, ...changes.filters.newValue };
  if (changes.region) region = changes.region.newValue;
  applySettings();
});

browser.runtime.onMessage.addListener((message) => {
  if (message === "count") return Promise.resolve(countHidden());
});

// Batch to one scan per frame while the page is still loading or changing.
let queued = false;
new MutationObserver(() => {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    scan();
  });
}).observe(root, { childList: true, subtree: true });

document.addEventListener("DOMContentLoaded", () => {
  checkedLinks = new WeakSet(); // Some were checked before their text had loaded.
  scan();
  redirectIfBlocked();
});

// Going back can restore a page as it was before the settings changed.
window.addEventListener("pageshow", (event) => {
  if (event.persisted) loadSettings();
});

init();
