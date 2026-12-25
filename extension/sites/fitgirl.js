"use strict";

// fitgirl-repacks.site: games are looked up by the address of their post.

const REFRESH_MS = 6 * 60 * 60 * 1000;
const RETRY_MS = 30 * 60 * 1000;

// Wrappers around one game in the grids and lists that carry no tags.
const ITEM_SELECTOR =
  ".swiper-slide, .widget-grid-view-image, .lcp_catlist li, .nav-links a";

let taggedSlugs = []; // From the site's own "Adult" tag.
let taggedAt = 0;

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

function isBlockedLink(link) {
  const slug = slugOf(link.href);
  if (!slug) return false;
  if (blocked.has(slug)) return true;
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

function scanFitGirl() {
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
    if (blocked.has(slugOf(location.href)) || hasAdultWords(title)) {
      single.classList.add(HIDDEN_CLASS);
    }
  }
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

const SITE = {
  home: "/",
  items: "#content article",
  builtIn: BUILT_IN_LISTS,
  listsKey: "newLists",
  moreAdult: () => [...BUILT_IN_SLUGS, ...taggedSlugs],
  scan: scanFitGirl,

  isBlockedPage: () =>
    blocked.has(slugOf(location.href)) ||
    (filters.adult && location.pathname.startsWith("/tag/adult/")) ||
    document.querySelector(`body.single article.${HIDDEN_CLASS}`),

  async load() {
    const saved = await browser.storage.local.get({ slugs: [], fetchedAt: 0 });
    taggedSlugs = saved.slugs;
    taggedAt = saved.fetchedAt;
  },

  async refresh() {
    if (Date.now() - taggedAt < REFRESH_MS) return;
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
  },
};
