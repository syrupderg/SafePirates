// Looks up every repack on IGDB and GOG, then writes the filter lists and store
// links into the extension as its built-in copy. GitHub Actions runs this daily
// and also writes data/data.json, which installed extensions download.
// Usage: node tools/update-igdb.mjs   (reads the key from ../.env)
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SITE = "https://fitgirl-repacks.site/wp-json/wp/v2";
const IGDB = "https://api.igdb.com/v4/games";
const GOG = "https://catalog.gog.com/v1/catalog";
const PC = 6;
const EROTIC = 42;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function request(url, options, tries = 4) {
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(url, options).catch((error) => error);
    if (response.ok) return response;
    const status = response.status ?? response.message;
    const retry = !response.status || response.status === 429 || response.status >= 500;
    if (!retry || attempt === tries) {
      const reason = (await response.json?.().catch(() => null))?.message ?? "";
      throw new Error(`${new URL(url).hostname} answered: ${status} ${reason}`.trim());
    }
    await sleep(1000 * attempt);
  }
}

// ---- Repacks on the site ----

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', nbsp: " " };
const decode = (text) =>
  text
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(code))
    .replace(/&(\w+);/g, (all, name) => ENTITIES[name] ?? all);

async function fetchRepacks() {
  const [category] = await (
    await request(`${SITE}/categories?slug=lossless-repack&_fields=id`)
  ).json();
  const page = (n) =>
    request(`${SITE}/posts?categories=${category.id}&per_page=100&page=${n}&_fields=link,title`);

  const first = await page(1);
  const total = Number(first.headers.get("X-WP-TotalPages"));
  const posts = await first.json();
  let next = 2;
  const worker = async () => {
    while (next <= total) posts.push(...(await (await page(next++)).json()));
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  return posts
    .map((post) => ({
      slug: new URL(post.link).pathname.split("/").filter(Boolean).at(-1),
      title: decode(post.title.rendered),
    }))
    .filter(({ slug }) => /^[\w%-]+$/.test(slug));
}

// ---- Matching titles to IGDB ----

const slugify = (name) =>
  name
    .replace(/Ø/g, "0") // "Yakuza Ø"
    .normalize("NFKD")
    .replace(/[\u0300-\u036f'’‘™®©]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

// Possible IGDB slugs for a repack, most specific first.
export function candidates({ slug, title }) {
  const name = title
    .replace(/\s+\+\s.*$/, "") // "+ 9 DLCs"
    .replace(/[\s,–-]+(?:v\d|build\s*\d|rev\.?\s*\d).*$/i, "") // ", v1.2.3"
    .replace(/\s*\([^)]*\)\s*$/, "");
  const edition = "(?:edition|bundle|collection|pack|cut)";
  const names = [name];
  const parts = name.split(/\s+\/\s+/);
  // "Fatal Frame / Project Zero: Maiden of Black Water": the subtitle belongs to
  // both names. The first name alone can be a different game, so it goes last.
  const subtitle = parts.at(-1).match(/:\s.*$/)?.[0];
  if (subtitle && !parts[0].includes(":")) {
    parts.push(parts[0]);
    parts[0] += subtitle;
  }
  for (const part of parts) {
    names.push(
      part,
      part.replace(new RegExp(`\\s*(?::|\\s[–-])\\s[^:–]*\\b${edition}\\s*$`, "i"), "")
    );
  }
  return [...new Set([...names.map(slugify), slug])].filter(Boolean);
}

async function logIn() {
  const id = process.env.TWITCH_CLIENT_ID;
  const secret = process.env.TWITCH_CLIENT_SECRET;
  if (!id || !secret) {
    throw new Error("Fill in TWITCH_CLIENT_ID and TWITCH_CLIENT_SECRET in the .env file first.");
  }
  const { access_token: token } = await (
    await request("https://id.twitch.tv/oauth2/token", {
      method: "POST",
      body: new URLSearchParams({
        client_id: id,
        client_secret: secret,
        grant_type: "client_credentials",
      }),
    })
  ).json();
  return { "Client-ID": id, Authorization: `Bearer ${token}` };
}

const GAME_FIELDS =
  "fields slug,platforms,themes,keywords.name,websites.url,total_rating_count,age_ratings.organization.name," +
  "age_ratings.rating_category.rating," +
  "age_ratings.rating_content_descriptions.description;";

async function fetchGames(slugs, headers) {
  // Same-named games get "--1", "--2" suffixes on IGDB.
  const wanted = slugs.flatMap((slug) => [slug, `${slug}--1`, `${slug}--2`]);
  const games = new Map();
  for (let i = 0; i < wanted.length; i += 500) {
    const list = wanted.slice(i, i + 500).map((slug) => `"${slug}"`).join(",");
    const response = await request(IGDB, {
      method: "POST",
      headers,
      body: `${GAME_FIELDS} where slug = (${list}); limit 500;`,
    });
    for (const game of await response.json()) games.set(game.slug, game);
    await sleep(300); // IGDB allows 4 requests a second.
  }
  return games;
}

// ---- Classifying ----

const DESCRIPTORS = {
  sexual: /\bsex|erotic/i,
  nudity: /nud(?:e|ity)/i,
  gore: /\bgore|(?:extreme|intense|graphic) violence/i,
};
const MILD = /\bmild\b/i;
// Labels also given to tame games (Stardew Valley has one in Japan), so they
// only count when the same board rated the game 17+ or 18+.
const VAGUE = /^(?:Sexuality|Sexual Themes|Conteúdo Sexual \(Sexual Content\))$/i;
const isVague = (board, description) =>
  VAGUE.test(description) || (board === "CERO" && /sexual/i.test(description));

// The labels meaning 17+ or 18+, and the region code the popup uses.
const BOARDS = {
  ESRB: { region: "US", mature: ["M", "AO"] },
  PEGI: { region: "EU", mature: ["18"] },
  CERO: { region: "JP", mature: ["Z"] },
  USK: { region: "DE", mature: ["18"] },
  GRAC: { region: "KR", mature: ["18+", "19+"] },
  CLASS_IND: { region: "BR", mature: ["18"] },
  ACB: { region: "AU", mature: ["R 18+", "RC"] }, // Plain "M" is only 15+.
};

// Keywords are added by IGDB's users, so only clear ones are used, and only as
// whole keywords: "violent plants" is Cuphead, "adult" is on ordinary games.
const KEYWORDS = {
  adult: ["nsfw", "eroge", "hentai", "hentai tales", "high sexual content"],
  sexual: ["sexual content", "high sexual content", "sexual themes", "sexual violence"],
  nudity: ["nudity", "partial nudity"],
  gore: ["gore", "gore system", "extreme violence"],
};
// Ratings for children, which outweigh what a user typed.
const CHILD_RATINGS = { ESRB: ["E", "E10+"], PEGI: ["3", "7"], USK: ["0", "6"] };

function keywordFlags(game) {
  const forChildren = (game.age_ratings ?? []).some((rating) =>
    CHILD_RATINGS[rating.organization?.name]?.includes(rating.rating_category?.rating)
  );
  if (forChildren) return [];
  const names = (game.keywords ?? []).map((keyword) => keyword.name.trim().toLowerCase());
  return Object.keys(KEYWORDS).filter((flag) =>
    KEYWORDS[flag].some((keyword) => names.includes(keyword))
  );
}

export function classify(game) {
  const flags = new Set(keywordFlags(game));
  const matureIn = new Set();
  const ratedIn = new Set();
  if (game.themes?.includes(EROTIC)) flags.add("adult");
  for (const rating of game.age_ratings ?? []) {
    const board = rating.organization?.name;
    const label = rating.rating_category?.rating;
    const descriptions = (rating.rating_content_descriptions ?? []).map(
      (d) => d.description ?? ""
    );
    const { region, mature: matureLabels = [] } = BOARDS[board] ?? {};
    const mature = matureLabels.includes(label);
    if (region && label !== "RP") ratedIn.add(region); // RP: rating pending.
    if (mature) matureIn.add(region);
    // Korea gives 19+ to golf and music games over simulated gambling, so that
    // alone only counts for people who picked Korea.
    const gamblingOnly = board === "GRAC" && descriptions.join() === "Gambling";
    if (mature && !gamblingOnly) flags.add("mature:any");
    for (const description of descriptions) {
      if (MILD.test(description)) continue;
      if (!mature && isVague(board, description)) continue;
      for (const [flag, pattern] of Object.entries(DESCRIPTORS)) {
        if (pattern.test(description)) flags.add(flag);
      }
      // "Adults Only" can also be for violence, as with Hatred.
      if (label === "AO" && DESCRIPTORS.sexual.test(description)) flags.add("adult");
    }
  }
  // Where a region has not rated the game, go by the other regions.
  for (const { region } of Object.values(BOARDS)) {
    const blocked = ratedIn.has(region) ? matureIn.has(region) : flags.has("mature:any");
    if (blocked) flags.add(`mature:${region}`);
  }
  return flags;
}

const ratingLabels = (game) =>
  new Set(
    (game.age_ratings ?? []).map((r) => `${r.organization?.name} ${r.rating_category?.rating}`)
  );

// Combine the IGDB entries that share a name.
function mergeFlags(found) {
  // An unrated namesake says nothing about the rated game.
  const rated = found.filter((game) => game.age_ratings?.length);
  const games = rated.length ? rated : found;
  const [first, ...rest] = games;
  const labels = ratingLabels(first);
  // A shared official rating means a re-release of one game: use everything.
  // Otherwise they may be unrelated games: keep only what is true of all.
  const sameGame = rest.every((game) => !ratingLabels(game).isDisjointFrom(labels));
  if (sameGame) {
    return classify({
      themes: games.flatMap((game) => game.themes ?? []),
      keywords: games.flatMap((game) => game.keywords ?? []),
      age_ratings: games.flatMap((game) => game.age_ratings ?? []),
    });
  }
  return rest.map(classify).reduce((all, flags) => all.intersection(flags), classify(first));
}

// Every IGDB game with this name, on PC if possible.
function findGames(slug, games) {
  const found = [slug, `${slug}--1`, `${slug}--2`].map((s) => games.get(s)).filter(Boolean);
  const onPc = found.filter((game) => game.platforms?.includes(PC));
  return onPc.length ? onPc : found;
}

function flagsFor(repack, games) {
  let result = null;
  for (const slug of candidates(repack)) {
    const found = findGames(slug, games);
    if (!found.length) continue;
    result = mergeFlags(found);
    // An "edition" entry may lack ratings that the base game has.
    if (result.size) break;
  }
  return result;
}

// Slugs of every PC game on IGDB that some filter could hide, repack or not.
async function fetchFlaggedSlugs(headers) {
  const keywords = [...new Set(Object.values(KEYWORDS).flat())].map((k) => `"${k}"`).join(",");
  const slugs = new Set();
  for (let last = 0; ; ) {
    const response = await request(IGDB, {
      method: "POST",
      headers,
      body:
        `${GAME_FIELDS} where id > ${last} & platforms = (${PC}) & ` +
        `(themes = (${EROTIC}) | age_ratings != null | keywords.name = (${keywords}));` +
        "sort id asc; limit 500;",
    });
    const games = await response.json();
    if (!games.length) return [...slugs];
    for (const game of games) {
      if (classify(game).size) slugs.add(game.slug.replace(/--\d+$/, ""));
    }
    last = games.at(-1).id;
    await sleep(300);
  }
}

// ---- GOG's store tags ----

// GOG's "nsfw" is also on games like Postal 4, and "violent" on Tomb Raider, so
// neither is used.
const GOG_TAGS = { hentai: "adult", "sexual-content": "sexual", nudity: "nudity", gore: "gore" };
const GOG_BOARDS = { esrbRating: 17, pegiRating: 18, uskRating: 18, brRating: 18 };

// Name -> { slug, flags, ratings } for every game in GOG's catalogue.
async function fetchGog() {
  const games = new Map();
  const seen = new Set();
  let after = "";
  for (;;) {
    const query = new URLSearchParams({
      limit: 100,
      order: "asc:externalProductId",
      productType: "in:game,pack",
      countryCode: "US",
      locale: "en-US",
      currencyCode: "USD",
      ...(after && { searchAfter: after }),
    });
    const page = await (await request(`${GOG}?${query}`)).json();
    const before = seen.size;
    for (const { id, title, slug, tags, ratings } of page.products) {
      seen.add(id);
      const flags = (tags ?? []).map((tag) => GOG_TAGS[tag.slug]).filter(Boolean);
      const game = { slug, flags, ratings: ratings ?? [] };
      for (const name of new Set([slugify(title), slug.replaceAll("_", "-")])) {
        // GOG can list a game twice, with the tags on only one of them.
        if (games.has(name)) games.get(name).flags.push(...flags);
        else games.set(name, game);
      }
    }
    if (seen.size >= page.productCount) return games;
    if (seen.size === before) throw new Error("its catalogue was incomplete");
    after = page.products.at(-1).id;
    await sleep(100);
  }
}

function gogFlags(repack, igdbFlags, igdbGames, gogGames) {
  const names = candidates(repack);
  // GOG often sells an edition next to the base game: use the tags of both.
  const found = names.map((name) => gogGames.get(name)).filter(Boolean);
  // Tags only count for games that are unrated, or officially 17+ or 18+.
  const official = found.flatMap((game) => game.ratings).filter(({ name }) => name in GOG_BOARDS);
  const rated =
    official.length > 0 || names.some((name) => igdbGames.get(name)?.age_ratings?.length);
  const mature =
    igdbFlags?.has("mature:any") ||
    official.some(({ name, ageRating }) => Number(ageRating) >= GOG_BOARDS[name]);
  return rated && !mature ? [] : found.flatMap((game) => game.flags);
}

// ---- Links ----

const SEARCH = "?"; // Tells the extension to link to a search instead.

// The extension rejects the whole file if any link has other characters
// (checkData in background.js), so such a game is searched for instead.
const linkSlug = (slug) => (/^[\w-]+$/.test(slug) ? slug : SEARCH);

// The one IGDB game a repack is, or SEARCH if several share its name.
function identify(repack, games) {
  const found = candidates(repack)
    .map((slug) => findGames(slug, games))
    .find((list) => list.length);
  if (!found) return null;
  const [top, second] = found.toSorted(
    (a, b) => (b.total_rating_count ?? 0) - (a.total_rating_count ?? 0)
  );
  if (!second) return top;
  const clear = top.total_rating_count >= 5 && !second.total_rating_count;
  return clear ? top : SEARCH;
}

// "igdb-slug|gog_slug". The first is empty if it equals the repack's own slug,
// the second if the game is not on GOG.
function linksFor(repack, igdbGames, gogGames) {
  const game = identify(repack, igdbGames);
  if (game === SEARCH) return `${SEARCH}|${SEARCH}`;

  const linked = (game?.websites ?? [])
    .map(({ url }) => url.match(/gog\.com\/.*\bgame\/+(\w+)/)?.[1].toLowerCase())
    .map((slug) => slug && gogGames.get(slug.replaceAll("_", "-")))
    .find(Boolean);
  const gog = linked ?? candidates(repack).map((name) => gogGames.get(name)).find(Boolean);

  const igdb = game ? (game.slug === repack.slug ? "" : linkSlug(game.slug)) : SEARCH;
  return `${igdb}|${gog ? linkSlug(gog.slug) : ""}`;
}

// ---- Lists ----

// How sites/1337x.js looks a game up. Sites differ on hyphens, "&"/"and" and
// "III"/"3".
const ROMAN = ["ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x"]; // From 2.
const nameKey = (slug) =>
  slug
    .split("-")
    .filter((word) => word !== "and")
    .map((word) => (ROMAN.includes(word) ? ROMAN.indexOf(word) + 2 : word))
    .join("");

const emptyLists = () => ({ adult: [], sexual: [], nudity: [], gore: [], mature: {} });

function addToLists(lists, key, flags) {
  const regions = [];
  for (const flag of flags) {
    if (flag.startsWith("mature:")) regions.push(flag.slice("mature:".length));
    else lists[flag].push(key);
  }
  if (regions.length) lists.mature[key] = regions.join(" ");
}

// A fixed order keeps the daily changes small.
const sortKeys = (object) =>
  Object.fromEntries(Object.entries(object).sort(([a], [b]) => (a < b ? -1 : 1)));

function sortLists(lists) {
  for (const list of Object.values(lists)) if (Array.isArray(list)) list.sort();
  lists.mature = sortKeys(lists.mature);
}

// ---- Main ----

async function main() {
  try {
    process.loadEnvFile(join(ROOT, ".env"));
  } catch {
    // logIn reports the missing key.
  }
  const headers = await logIn();
  console.log("Reading the repack list…");
  const repacks = await fetchRepacks();
  console.log(`Looking up ${repacks.length} repacks on IGDB and GOG…`);
  const [games, gogGames] = await Promise.all([
    fetchGames([...new Set(repacks.flatMap(candidates))], headers),
    fetchGog().catch((error) => {
      if (process.env.CI) throw error; // Keep the last published lists instead.
      console.warn(`Skipped GOG, so its tags and links are missing this time: ${error.message}`);
      return new Map();
    }),
  ]);

  const lists = emptyLists();
  const links = {};
  const nameFlags = new Map(); // For sites that don't use FitGirl's addresses.
  const addName = (slug, flags) => {
    const key = nameKey(slug);
    if (!/^[a-z0-9]+$/.test(key)) return;
    nameFlags.set(key, new Set([...(nameFlags.get(key) ?? []), ...flags]));
  };
  let matched = 0;
  for (const repack of repacks) {
    links[repack.slug] = linksFor(repack, games, gogGames);
    const igdbFlags = flagsFor(repack, games);
    if (igdbFlags) matched++;
    const flags = new Set([
      ...(igdbFlags ?? []),
      ...gogFlags(repack, igdbFlags, games, gogGames),
    ]);
    addToLists(lists, repack.slug, flags);
    // Only the whole name: "Fatal Frame" alone can be a different game.
    addName(candidates(repack)[0], flags);
  }
  if (matched < repacks.length * 0.8) {
    throw new Error(`Only ${matched} of ${repacks.length} matched, so the old lists were kept.`);
  }

  console.log("Looking up all other games…");
  const flagged = new Set(await fetchFlaggedSlugs(headers));
  for (const [name, { flags }] of gogGames) if (flags.length) flagged.add(name);
  // Again by name, to include harmless games that share it.
  const namesakes = await fetchGames([...flagged], headers);
  for (const slug of flagged) {
    const game = { slug, title: slug };
    const igdbFlags = flagsFor(game, namesakes);
    addName(slug, [...(igdbFlags ?? []), ...gogFlags(game, igdbFlags, namesakes, gogGames)]);
  }
  const names = emptyLists();
  for (const [key, flags] of nameFlags) addToLists(names, key, flags);

  sortLists(lists);
  sortLists(names);
  const sortedLinks = sortKeys(links);
  const date = new Date().toISOString();

  const write = (file, name, data) =>
    writeFileSync(
      join(ROOT, "extension", file),
      '"use strict";\n\n// Generated by tools/update-igdb.mjs from IGDB.com and GOG.com data. Do not edit.\n' +
        `const ${name} = ${JSON.stringify(data, null, 1)};\n`
    );
  write("igdb.js", "BUILT_IN_LISTS", { date, lists });
  write("names.js", "BUILT_IN_NAMES", { date, lists: names });
  write("game-links.js", "BUILT_IN_LINKS", { date, links: sortedLinks });
  // Only on GitHub, so that local runs don't conflict with its daily commits.
  if (process.env.CI) {
    mkdirSync(join(ROOT, "data"), { recursive: true });
    writeFileSync(
      join(ROOT, "data/data.json"),
      JSON.stringify({ date, lists, names, links: sortedLinks }, null, 1) + "\n"
    );
  }
  const xpi = join(ROOT, "dist/safe-pirates.xpi");
  mkdirSync(dirname(xpi), { recursive: true });
  rmSync(xpi, { force: true });
  execFileSync("zip", ["-qr", xpi, "."], { cwd: join(ROOT, "extension") });

  console.log(`Matched ${matched} of ${repacks.length} on IGDB.`);
  for (const [flag, list] of Object.entries(lists)) {
    console.log(`  ${flag}: ${Object.keys(list).length}`);
  }
  console.log("Games by name:");
  for (const [flag, list] of Object.entries(names)) {
    console.log(`  ${flag}: ${Object.keys(list).length}`);
  }
  const onGog = Object.values(links).filter((link) => /\|\w/.test(link)).length;
  console.log(`  GOG links: ${onGog}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
