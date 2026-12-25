"use strict";

const $ = (id) => document.getElementById(id);
const checkbox = $("enabled");
const fieldset = $("filters");
const options = [...fieldset.querySelectorAll("input")];
const regionSelect = $("region");

let lock = null; // The stored password hash, if a password is set.

async function showStatus() {
  if (!checkbox.checked) {
    $("status").textContent = "Filter is off.";
    return;
  }
  try {
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    const count = await browser.tabs.sendMessage(tab.id, "count");
    $("status").textContent = `${count} hidden on this page.`;
  } catch {
    // No content script in this tab.
    $("status").textContent = "Works on fitgirl-repacks.site and 1337x.";
  }
}

function showRegion() {
  $("mature-label").textContent = REGIONS[regionSelect.value].label;
}

function showError(id, message) {
  $(id).textContent = message;
  $(id).hidden = !message;
}

// ---- Filters ----

for (const [code, { name }] of Object.entries(REGIONS)) {
  regionSelect.add(new Option(name, code));
}

checkbox.addEventListener("change", async () => {
  fieldset.disabled = !checkbox.checked;
  await browser.storage.local.set({ enabled: checkbox.checked });
  showStatus();
});

fieldset.addEventListener("change", async () => {
  const filters = Object.fromEntries(options.map((o) => [o.name, o.checked]));
  showRegion();
  await browser.storage.local.set({ filters, region: regionSelect.value });
  showStatus();
});

$("block-fakes").addEventListener("change", (event) =>
  browser.storage.local.set({ blockFakes: event.target.checked })
);

// ---- Password ----

function showSettings() {
  $("unlock").hidden = true;
  $("settings").hidden = false;
  $("new-password-form").hidden = true;
  $("password-buttons").hidden = false;
  $("set-password").textContent = lock ? "Change password" : "Set a password";
  $("remove-password").hidden = !lock;
}

$("unlock").addEventListener("submit", async (event) => {
  event.preventDefault();
  const input = $("unlock-password");
  const correct = await opensLock(lock, input.value);
  input.value = "";
  showError("unlock-error", correct ? "" : "Wrong password.");
  if (correct) showSettings();
  else input.focus();
});

$("set-password").addEventListener("click", () => {
  $("password-buttons").hidden = true;
  $("new-password-form").hidden = false;
  $("new-password").focus();
});

$("cancel-password").addEventListener("click", () => {
  $("new-password-form").reset();
  showError("new-password-error", "");
  showSettings();
});

$("new-password-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const password = $("new-password").value;
  if (password !== $("repeat-password").value) {
    showError("new-password-error", "The passwords don't match.");
    return;
  }
  showError("new-password-error", "");
  lock = await createLock(password);
  await browser.storage.local.set({ lock });
  event.target.reset();
  showSettings();
});

$("remove-password").addEventListener("click", async () => {
  await browser.storage.local.remove("lock");
  lock = null;
  showSettings();
});

// ---- Start ----

browser.runtime.getPlatformInfo().then(({ os }) => {
  document.documentElement.classList.toggle("android", os === "android");
});
$("version").textContent = `Version ${browser.runtime.getManifest().version}`;

browser.storage.local
  .get({ enabled: true, filters: {}, region: DEFAULT_REGION, blockFakes: true, lock: null })
  .then((saved) => {
    const filters = { ...DEFAULT_FILTERS, ...saved.filters };
    checkbox.checked = saved.enabled;
    fieldset.disabled = !saved.enabled;
    for (const option of options) option.checked = filters[option.name];
    $("block-fakes").checked = saved.blockFakes;
    regionSelect.value = saved.region;
    showRegion();
    showStatus();

    lock = saved.lock;
    if (lock) {
      $("unlock").hidden = false;
      $("unlock-password").focus();
    } else {
      showSettings();
    }
  });
