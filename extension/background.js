"use strict";

// ---- Daily lists from GitHub ----

const DATA_URL = "https://raw.githubusercontent.com/syrupderg/SafePirates/main/data/data.json";
const HOUR_MS = 60 * 60 * 1000;
const LIST_NAMES = ["adult", "sexual", "nudity", "gore"];

const isSlug = (value) => typeof value === "string" && /^[\w%-]+$/.test(value);

const areLists = (lists) =>
  LIST_NAMES.every((name) => lists[name].length > 0 && lists[name].every(isSlug)) &&
  Object.keys(lists.mature).length > 0 &&
  Object.values(lists.mature).every((regions) => /^[A-Za-z ]+$/.test(regions));

// Never let a broken or tampered file replace lists that work.
function checkData({ date, lists, names, links }) {
  const valid =
    !Number.isNaN(Date.parse(date)) &&
    areLists(lists) &&
    areLists(names) &&
    Object.keys(links).length > 0 &&
    Object.values(links).every((link) => /^(?:[\w-]*|\?)\|(?:[\w-]*|\?)$/.test(link));
  if (!valid) throw new Error("the file is not valid");
}

let refreshing = null;

async function refreshData() {
  const { nextDataCheck } = await browser.storage.local.get({ nextDataCheck: 0 });
  if (Date.now() < nextDataCheck) return;
  try {
    const response = await fetch(DATA_URL, { credentials: "omit", cache: "no-cache" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    checkData(data);
    const { date, lists, names, links } = data;
    await browser.storage.local.set({
      newLists: { date, lists }, // By FitGirl address.
      newNames: { date, lists: names }, // By game name, for other sites.
      newLinks: { date, links },
      nextDataCheck: Date.now() + 24 * HOUR_MS,
    });
  } catch (error) {
    console.warn("Safe Pirates: could not download new lists.", error);
    await browser.storage.local.set({ nextDataCheck: Date.now() + HOUR_MS });
  }
}

// Sent by content.js, so GitHub is only contacted while a supported site is open.
browser.runtime.onMessage.addListener((message) => {
  if (message !== "refresh-data") return;
  refreshing ??= refreshData().finally(() => (refreshing = null));
  return refreshing;
});

// ---- Fake sites ----

// fake-rules.json stops the obvious fakes before Firefox contacts them. The
// code below shows the warning, and catches typos the rule can't describe.

const recentlyWarned = new Set();

async function warnIfFake({ tabId, frameId, url }, loadReplace) {
  if (frameId !== 0) return;
  const { hostname } = new URL(url);
  if (!isFakeHost(hostname)) return;

  // One visit can trigger several of the events below.
  const visit = `${tabId} ${hostname}`;
  if (recentlyWarned.has(visit)) return;
  recentlyWarned.add(visit);
  setTimeout(() => recentlyWarned.delete(visit), 1000);

  const { blockFakes } = await browser.storage.local.get({ blockFakes: true });
  if (!blockFakes) return;
  const warning = browser.runtime.getURL(`warning.html#${encodeURIComponent(hostname)}`);
  try {
    await browser.tabs.update(tabId, { url: warning, loadReplace });
  } catch {
    // Firefox for Android does not know loadReplace and rejects the call.
    await browser.tabs.update(tabId, { url: warning });
  }
}

const webPages = { url: [{ schemes: ["http", "https"] }] };
const { onBeforeNavigate, onErrorOccurred, onCommitted } = browser.webNavigation;
onBeforeNavigate.addListener((details) => warnIfFake(details, false), webPages);
// Fakes reached through a redirect: stopped by the rule, or already opened (then
// the fake is replaced in the tab's history).
onErrorOccurred.addListener((details) => warnIfFake(details, false), webPages);
onCommitted.addListener((details) => warnIfFake(details, true), webPages);

async function syncRule() {
  const { blockFakes } = await browser.storage.local.get({ blockFakes: true });
  const change = blockFakes ? "enableRulesetIds" : "disableRulesetIds";
  await browser.declarativeNetRequest.updateEnabledRulesets({ [change]: ["fakes"] });
}

browser.storage.onChanged.addListener((changes) => {
  if (changes.blockFakes) syncRule();
});
// Firefox turns the rule back on whenever the extension is updated.
browser.runtime.onInstalled.addListener(syncRule);
