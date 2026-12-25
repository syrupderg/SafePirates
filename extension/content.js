"use strict";

// Shared by every site. The file in sites/, loaded first, defines SITE: how to
// find that site's games.

const OFF_CLASS = "safe-pirates-off";
const ADULT_OFF_CLASS = "safe-pirates-adult-off";
const HIDDEN_CLASS = "safe-pirates-hidden";

// Whole words only, so "Bloodlust" or "Wanderlust" are left alone.
const NSFW_WORDS =
  /\b(?:hentai|nsfw|eroge|erotic\w*|porn\w*|sex|nud(?:e|ity)|lewd|milfs?|bdsm|succubus|nymphomaniac|uncensor\w*|unrated|adults?[ -]only)\b|\b18\+/i;

const root = document.documentElement;
let lists = SITE.builtIn.lists;
let enabled = false; // Until the saved settings have loaded.
let filters = DEFAULT_FILTERS;
let region = DEFAULT_REGION;
let checkedLinks = new WeakSet(); // Skipped by later scans of the same page.
// What the site file looks games up in: page slugs or game names.
let blocked = new Set([...lists.adult, ...SITE.moreAdult()]);

function applySettings() {
  root.classList.toggle(OFF_CLASS, !enabled);
  root.classList.toggle(ADULT_OFF_CLASS, !filters.adult);
  blocked = new Set(filters.adult ? [...lists.adult, ...SITE.moreAdult()] : []);
  for (const name of ["sexual", "nudity", "gore"]) {
    if (filters[name]) lists[name].forEach((game) => blocked.add(game));
  }
  if (filters.mature) {
    for (const [game, regions] of Object.entries(lists.mature)) {
      if (regions.split(" ").includes(region)) blocked.add(game);
    }
  }
  for (const el of document.querySelectorAll(`.${HIDDEN_CLASS}`)) {
    el.classList.remove(HIDDEN_CLASS);
  }
  checkedLinks = new WeakSet();
  SITE.scan();
  redirectIfBlocked();
  updateNotice();
}

const hasAdultWords = (text) => filters.adult && NSFW_WORDS.test(text);

let leaving = false; // Redirecting again would restart the homepage's loading.

// Leave a hidden game's own page and the adult sections.
function redirectIfBlocked() {
  if (!enabled || leaving || !SITE.isBlockedPage()) return;
  leaving = true;
  location.replace(SITE.home); // Keeps the blocked page out of history, so Back works.
}

// Explain a list where every item is hidden, and keep its page links usable.
function updateNotice() {
  document.querySelector(".safe-pirates-notice")?.remove();
  if (!enabled || document.readyState === "loading") return;
  const items = [...document.querySelectorAll(SITE.items)];
  if (!items.length || !items.every((item) => item.classList.contains(HIDDEN_CLASS))) return;

  const notice = document.createElement("p");
  notice.className = "safe-pirates-notice";
  notice.textContent =
    "Safe Pirates hid everything on this page. You can change what it hides in its settings.";
  (items[0].closest("table, .library-box") ?? items[0]).before(notice);
}

function countHidden() {
  const all = document.querySelectorAll(`.${HIDDEN_CLASS}`);
  return [...all].filter(
    (el) => !el.parentElement.closest(`.${HIDDEN_CLASS}`)
  ).length;
}

async function loadSettings() {
  const { listsKey } = SITE;
  const saved = await browser.storage.local.get({
    enabled: true,
    filters: {},
    region: DEFAULT_REGION,
    [listsKey]: null,
  });
  enabled = saved.enabled;
  filters = { ...DEFAULT_FILTERS, ...saved.filters };
  region = saved.region;
  // After an extension update, the built-in lists may be the newer ones.
  lists = (saved[listsKey]?.date > SITE.builtIn.date ? saved[listsKey] : SITE.builtIn).lists;
  await SITE.load?.();
  applySettings();
}

async function init() {
  await loadSettings();
  browser.runtime.sendMessage("refresh-data").catch(() => {});
  await SITE.refresh?.();
}

browser.storage.onChanged.addListener((changes) => {
  if (changes[SITE.listsKey]) loadSettings();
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
    SITE.scan();
  });
}).observe(root, { childList: true, subtree: true });

document.addEventListener("DOMContentLoaded", () => {
  checkedLinks = new WeakSet(); // Some were checked before their text had loaded.
  SITE.scan();
  redirectIfBlocked();
  updateNotice();
});

// Going back can restore a page as it was before the settings changed.
window.addEventListener("pageshow", (event) => {
  if (event.persisted) loadSettings();
});

init();
