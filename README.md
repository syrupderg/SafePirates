<img src="extension/icons/icon.svg" alt="" width="96">

# Safe Pirates

A Firefox extension that hides NSFW games on [fitgirl-repacks.site](https://fitgirl-repacks.site/) and 1337x. On FitGirl's site, it also links games to IGDB and GOG, and it blocks fake copies of that site.

## Features

- **Hides adult games** across the site: posts, search results, popular grids, the A-Z list and the updates list. Opening a hidden game's page takes you to the homepage.
- **Works on 1337x** (`1337x.to`, `1337x.st`, `x1337x.cc`, `x1337x.ws`, `x1337x.eu` and `x1337x.se`). Hides the XXX category, adult games and films with the "Erotic" genre, and applies the optional filters to PC games.
- **Optional filters** for sexual content, nudity, gore, and games rated 17+ or 18+. You choose which region's age ratings to use: ESRB, PEGI, CERO, USK, GRAC, ClassInd or ACB.
- **Blocks fake FitGirl sites.** Any other address that uses the FitGirl Repacks name, or a close misspelling of it, is replaced with a warning page.
- **IGDB and GOG buttons** on game posts.
- **Password lock** for the settings.

## Install

You need Firefox 142 or newer, on desktop or Android.

### Desktop

1. Open the [latest release](https://github.com/syrupderg/SafePirates/releases/latest) in Firefox.
2. Click `safe-pirates.xpi` and accept the prompt.
3. To keep the icon in view, click the puzzle piece in the toolbar, then the gear next to Safe Pirates, and choose **Pin to Toolbar**.

Releases are signed by Mozilla, and Firefox installs updates automatically.

### Android

1. Download `safe-pirates.xpi` from the [latest release](https://github.com/syrupderg/SafePirates/releases/latest).
2. In Firefox, open **Settings → About Firefox** and tap the Firefox logo six times.
3. Go back to **Settings**, tap **Install extension from file**, and pick the file. This option disappears when Firefox restarts.

To open the settings, tap Firefox's menu, then **Extensions → Safe Pirates**.

If a new version doesn't arrive by itself, install it the same way.

## Limits

- Filters rely on tags and ratings from FitGirl, IGDB and GOG. Games with missing or wrong data can slip through or be hidden by mistake.
- On 1337x, a film's genre is only known in the movie library and on the film's own page, so erotic films can still show in ordinary lists and searches.
- On 1337x, games are recognised by the name in the torrent's title. Unknown or unusually written names stay visible, and a game that shares its name with a hidden one can be hidden by mistake.
- Fake sites are recognised by their address, so a copy with an unrelated name isn't caught.
- Firefox turns extensions off in private windows unless you allow them, so nothing is hidden or blocked there by default.
- The password only protects the settings. It doesn't stop someone from removing the extension or using another browser. If you forget it, reinstall the extension.

## Privacy

Safe Pirates doesn't collect any data. It downloads:

- new game lists from this repository, about once a day, while you're on a supported site
- FitGirl's own list of adult games, at most every 6 hours, while you're on that site

Addresses are checked for fake sites on your computer. IGDB and GOG are only contacted if you click their buttons.

## How the game lists are made

[`tools/update-igdb.mjs`](tools/update-igdb.mjs) looks up every repack on IGDB and in GOG's catalogue, and collects the names of all other PC games the filters could hide, then writes the lists. GitHub Actions runs it daily and publishes [`data/data.json`](data/data.json). A copy is built into the extension as a fallback.

If a game is wrongly hidden or missed, please [open an issue](https://github.com/syrupderg/SafePirates/issues).

## Development

There is no build step. `extension/content.js` is shared by all sites, and each site has its own file in `extension/sites/`. To try a local copy, open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on…** and pick `extension/manifest.json`.

To update the lists yourself, you need Node.js 22 or newer, `zip`, and a [Twitch application](https://dev.twitch.tv/console) for the IGDB API. Put its details in a `.env` file in the project folder:

```
TWITCH_CLIENT_ID=your-client-id
TWITCH_CLIENT_SECRET=your-client-secret
```

Then run:

```bash
node tools/update-igdb.mjs
```

To release a new version, raise `version` in `extension/manifest.json` and push to `main`. GitHub Actions signs it with Mozilla and publishes it. This needs the `AMO_API_KEY` and `AMO_API_SECRET` repository secrets, and the daily update needs the two Twitch ones.

## License

[GPL-3.0](LICENSE)

Safe Pirates isn't affiliated with FitGirl Repacks, IGDB, GOG or Mozilla. Game data comes from [IGDB.com](https://www.igdb.com/) and [GOG.com](https://www.gog.com/).
