"use strict";

const OFFICIAL_HOST = "fitgirl-repacks.site";
const BRAND = "fitgirlrepack";
const MAX_TYPOS = 2;

// "fitgirl" alone is also used by fitness sites, so it needs one of these too.
const PIRACY_WORDS = /repack|game|torrent|crack|download|pirate|^pc|pc$/;

const isOrIsUnder = (host, domain) => host === domain || host.endsWith(`.${domain}`);

// Fewest typos needed to find `word` anywhere in `text`.
function typosToFind(word, text) {
  let row = Array.from({ length: word.length + 1 }, (_, i) => i);
  let best = row.at(-1);
  for (const char of text) {
    const next = [0]; // A match may start at any position.
    for (let i = 1; i <= word.length; i++) {
      next[i] = Math.min(
        row[i - 1] + (word[i - 1] === char ? 0 : 1),
        row[i] + 1,
        next[i - 1] + 1
      );
    }
    row = next;
    best = Math.min(best, row.at(-1));
  }
  return best;
}

// The official site says it is the only one, so any other address using its
// name, or a near-miss of it, is a fake.
function isFakeHost(hostname) {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  if (isOrIsUnder(host, OFFICIAL_HOST)) return false;
  if (isOrIsUnder(host, "disqus.com")) return false; // Hosts its real comments.

  const labels = host
    .replace(/xn--/g, "") // Lookalike letters are left out of these names.
    .replace(/0/g, "o")
    .replace(/1/g, "i")
    .replace(/3/g, "e")
    .replace(/4/g, "a")
    .replace(/5/g, "s")
    .split(".")
    .map((label) => label.replace(/[^a-z]/g, ""));
  const text = labels.join("");
  if (typosToFind(BRAND, text) <= MAX_TYPOS) return true;
  return (
    text.includes("fitgirl") &&
    labels.some((label) => PIRACY_WORDS.test(label.replace("fitgirl", "")))
  );
}
