"use strict";

// Adds IGDB and GOG links under the title of each game post. Each repack has a
// "igdb-slug|gog_slug"; tools/update-igdb.mjs explains the format.

const SEARCH = "?";

function searchTerm(title) {
  return title
    .replace(/\s+[+/]\s.*$/, "") // "+ 9 DLCs", "/ GTA 5"
    .replace(/[\s,–-]+(?:v\d|build\s*\d).*$/i, "") // ", v1.2.3"
    .replace(/\s*\([^)]*\)\s*$/, "")
    .trim();
}

function makeLink(site, pageUrl, searchUrl, term) {
  const link = document.createElement("a");
  link.href = pageUrl ?? searchUrl + encodeURIComponent(term);
  link.textContent = pageUrl ? site : `Search ${site}`;
  link.title = pageUrl ? `${term} on ${site}` : `Search ${site} for ${term}`;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  return link;
}

function addLinks(article, links) {
  const header = article.querySelector(".entry-header");
  const heading = header?.querySelector(".entry-title");
  if (!heading || header.querySelector(".safe-pirates-links")) return;

  const postUrl = heading.querySelector("a")?.href ?? location.href;
  const slug = new URL(postUrl).pathname.split("/").filter(Boolean)[0];
  // Repacks newer than the list are searched for on both sites.
  const known = Object.hasOwn(links, slug) ? links[slug] : `${SEARCH}|${SEARCH}`;
  const [igdb, gog] = known.split("|");
  const term = searchTerm(heading.textContent);

  const box = document.createElement("div");
  box.className = "entry-meta safe-pirates-links";
  box.append(
    makeLink(
      "IGDB",
      igdb === SEARCH ? null : `https://www.igdb.com/games/${igdb || slug}`,
      "https://www.igdb.com/search?type=1&q=",
      term
    )
  );
  if (gog) {
    box.append(
      makeLink(
        "GOG",
        gog === SEARCH ? null : `https://www.gog.com/en/game/${gog}`,
        "https://www.gog.com/en/games?query=",
        term
      )
    );
  }
  header.append(box);
}

browser.storage.local.get({ newLinks: null }).then(({ newLinks }) => {
  const { links } = newLinks?.date > BUILT_IN_LINKS.date ? newLinks : BUILT_IN_LINKS;
  for (const article of document.querySelectorAll("article.category-lossless-repack")) {
    addLinks(article, links);
  }
});
