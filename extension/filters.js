"use strict";

// What to hide until the user changes it in the popup.
const DEFAULT_FILTERS = {
  adult: true,
  sexual: false,
  nudity: false,
  gore: false,
  mature: false,
};

// Whose age ratings the "mature" filter goes by. Codes match igdb.js.
const DEFAULT_REGION = "US";
const REGIONS = {
  any: { name: "Any region", label: "Rated 17+ or 18+ anywhere" },
  US: { name: "US & Canada (ESRB)", label: "Rated M (17+) or Adults Only" },
  EU: { name: "Europe (PEGI)", label: "Rated PEGI 18" },
  JP: { name: "Japan (CERO)", label: "Rated CERO Z (18+)" },
  DE: { name: "Germany (USK)", label: "Rated USK 18" },
  KR: { name: "South Korea (GRAC)", label: "Rated 19+" },
  BR: { name: "Brazil (ClassInd)", label: "Rated 18" },
  AU: { name: "Australia (ACB)", label: "Rated R 18+" },
};
