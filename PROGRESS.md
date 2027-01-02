# Progress log

Newest first. Each nightly run adds one entry: date, what changed, what to do next, anything blocked.

## 2027-01-02 (nightly: performance)

- MapLibre and its styles now load as a separate chunk (`src/maplib.ts`), started right after the panel is drawn. What the browser needs before the panel shows dropped from about 318 kB JS + 14 kB CSS gzip to about 16 kB JS + 4 kB CSS. The map chunk (about 308 kB JS + 10 kB CSS gzip) and the map worker follow in parallel with the timetable data.
- While the map loads its area shows a calm grey background. "Tap the map" works even if pressed before the map is ready. If the map chunk can't load or WebGL is missing, the app runs without a map as before (checked by blocking the chunk in Playwright).
- Our style tweaks for MapLibre popups and controls now sit under `#map` so they still win over MapLibre's CSS, which arrives later.
- Tested with Playwright on synthetic data, desktop 1280 × 820 and iPhone 13 (example → cards → second card → Share): map, routes, line badges, reach glow and credit unchanged, no console errors. Tests and tsc pass. Actions run green and deployed.
- Next: backlog item 10 (main line for each person's trip).

## 2027-01-01 (nightly: accessibility)

- Keyboard: focus now stays on the control you used when the panel redraws (before, every click dropped focus to the page start). After choosing a station, cancelling or pressing Escape, focus goes back to that person's start point; after removing someone, to "Add someone". The panel comes before the map in the tab order.
- Arrow keys: Down from the search field moves into the matches, Up/Down through them, Enter picks. Up/Down/Home/End move between the result cards. Escape closes the search and also ends "tap the map".
- Screen readers: labels for the search field ("Starting point of Anna: search…"), start point buttons, remove buttons, open-map links, walk chips and the day, time, limit and place groups; names read next to the coloured initials on cards; decorative symbols hidden. A polite live region announces the fairest spot when it changes and the number of search matches. EN and DE.
- Focus states: clear outline on search matches, the name field and the search field. Contrast checked for all text and badge colours (all at least 4.5 : 1); the dashed "Add someone" border raised to 3 : 1.
- Bug fixed along the way: every redraw (time, limit, card, data arriving) scrolled the panel back to the top, and on phones the jump to the results after the example was lost. The panel now keeps its scroll position, and "tap the map"/search no longer shift the whole panel up.
- Small things from the last runs done: the map credit and the footer line are now German in German ("Fahrplan © MVV"); "only N min more" lines use a neutral dot instead of ✓.
- Tested with Playwright on synthetic data: keyboard-only flow on desktop 1280 × 820 (example, cards, add a person by search, Escape, remove, language), iPhone 13 tap flow (example → results → second card → search → share → time). Actions run green and deployed.
- Next: backlog item 8 (performance: lazy-load MapLibre, first load under 400 kB gzip; now about 318 kB JS + 14 kB CSS gzip, most of it MapLibre).

## 2026-12-31 (nightly: why this spot, reach layer)

- Each result card now has a short "why" line, comparing the three suggestions: "Shortest longest trip · most even trips · least travel in total" (whichever apply), or for the others "Longest trip only 3 min more than at no. 1". Over the limit it names who would travel too long ("Ben would travel 6 min longer than your limit"). English and German. The fairness rule and ranking are unchanged.
- Map: a soft green glow (about 700 m) around every station the whole group reaches within the chosen limit; darker green = shorter longest trip. A small legend under the cards says how many stations that is. Updates with the time slot and limit; hidden when no station is within the limit or there is no map.
- New `Planner.longestTo()` in `src/fair.ts` with a test (8 tests pass).
- Checked with Playwright on synthetic data (desktop 1280 × 820 and iPhone 13, EN and DE): example group, cards, second card, legend. Actions run green and deployed.
- Small things noticed: the map attribution says "Timetable" also in German (from the last run); the ✓ in front of an "only N min more" line could be a neutral dot.
- Next: backlog item 7 (accessibility: keyboard navigation, focus states, ARIA labels, contrast).

## 2026-12-30 (nightly: link previews)

- Shared links now show a proper preview card in chat apps: Open Graph and Twitter meta tags (title, description, 1200 × 630 image with size and alt text, site name, locale), plus canonical and hreflang links.
- Two preview images, `public/og-en.png` and `public/og-de.png` (~130 kB each): navy background, logo, headline, three coloured routes meeting at one white point. They are drawn from `pipeline/og-image.mjs` (Playwright + Inter) and committed, so the Actions build needs no browser. Re-run it by hand after a design change.
- German previews: new `de/index.html` with German meta tags. It forwards to the app with `?lang=de` and keeps the group (`#...`). The share button now links to `.../treffly/de/#...` when the app is in German, otherwise `.../treffly/#...`. A language the visitor chose earlier still wins over `?lang`; the parameter is removed from the address after reading.
- Service worker: navigations to `de/` are not stored as the app page; offline, `de/` forwards to the cached app in German.
- Tested with Playwright: an iPhone 13 with an English browser opening a `/de/` share link lands on the app in German with both people and results; sharing from German gives a `/de/` link, from English the plain link. Layout unchanged on desktop and phone.
- Small thing noticed: the map's attribution box says "Timetable" also in German. Could be translated in a later run.
- Next: backlog item 6 ("why this spot" line and heat layer).

## 2026-12-28 (fixes, Saheel's request)

- Blank page: without WebGL2, MapLibre throws and nothing was drawn. The app now runs without the map and says so.
- If the background map can't load (service down, offline, 15 s timeout), a plain background is used and pins and routes still show.
- Share links: names with a comma, "%" or "~" broke the link. New `src/share.ts`; old links still work.
- Removing and adding people no longer gives two people the same colour or default name. The chosen station stays selected when the limit or time changes. Tapping times quickly or while offline no longer mixes data.
- Weekly build failed on 7 Dec: before the timetable change the feed had most city buses only until 12 Dec, and only coming Sundays were considered. The pipeline now compares trips per operator and uses the last complete day if one is missing.
- First tests (`npm test`), run in every build before the data step. README rewritten.
- Next: backlog item 5 (link previews / Open Graph image).

## 2026-11-28 (nightly: installable app, works offline)

- Treffly can now be installed to the home screen (Android/Chrome/Edge show an "Install app" link in the footer; on iPhone it is Share › Add to Home Screen) and works offline.
- New icon: three people (coral, blue, yellow) joined at one white meeting point on the navy brand colour. SVG plus PNG 192/512, maskable 512 and Apple touch icon (180). The in-app logo now uses the same icon. `public/manifest.webmanifest` added.
- Service worker `sw.js` is written at build time by a small Vite plugin (`vite.config.ts`, template `pipeline/sw-template.js`). App files (hashed names) come from the cache; the page and all data are network first, cache only as offline fallback. Install keeps network, geo and venues; every slot/route file a visitor uses is kept too (including those loaded on the first visit, before the worker ran). The cache name is a hash of app + data, so each deploy replaces it and old and new timetable data never mix. Map tiles are not cached (OpenFreeMap is left as it was); offline the map is blank but search and results work.
- Privacy text (EN/DE) now says the app and timetable are kept in the browser cache. Nothing is sent anywhere.
- Tested with Playwright: worker registers, offline reload shows the app with both people and the travel times; iPhone 13 flow (two stations → 3 cards → Share) unchanged. Actions run green and deployed.
- Next: backlog item 5 (link previews / Open Graph image).

## 2026-11-27 (nightly: bus stops as starting points)

- People can now start from any MVV bus stop in the city box (1,748 stops on real data), not only rail and tram stations. Bus stops are starting points only; meeting points stay the 315 stations.
- Pipeline: for every bus stop and slot it runs the same connection scan (up to 60 min, median over the hour incl. waiting) and keeps the 8 stations reached fastest plus the route there. Output `fd-<slot>.bin` (~42 kB each) and `paths/<slot>/s<n>.json` (100 stops per file, loaded on demand). Stops with the same name as a station within 300 m are left out. Build still ~2 min, site ~12 MB.
- App: search shows bus stops after stations (with a "Bus" badge); a map pin or "my location" may also walk up to 600 m to a bus stop; routes and line chips include the bus (e.g. 187 › S8). Share links: a bus stop picked from the list is shared as that stop; map pins are still shared only as the nearest station.
- Check script: new "Bus stops" section. Real data, weekday evening: 1.3 % of stops reach no station within 60 min, average 13 min to the nearest station; Sundays and nights 6–9 % (lines without service then). These people fall back to walking to a station within 1.5 km. Known pairs unchanged (Studentenstadt → Marienplatz 12, Pasing → Ostbahnhof 19).
- Next: backlog item 4 (PWA).

## 2026-11-26 (nightly: data check, station names)

- New `pipeline/check.mjs`, run as the last step of every build (a failure blocks the deploy; results also go to the Actions run summary). It prints known pairs, per-slot unreachable share, zero-minute pairs and duplicate names, and fails on missing stations, impossible values or more than 10 % unreachable pairs.
- First result on real data (315 stations, feed 20261102): Studentenstadt → Marienplatz 12 min, Pasing → Ostbahnhof 19, Garching → Sendlinger Tor 27, Marienplatz → Hauptbahnhof 4–5 (shorter than the ~8 reference, but plausible on the S-Bahn trunk with trains every few minutes). Unreachable pairs 0–0.7 %, no zero-minute pairs, no duplicate names. 1–127 pairs per slot exceed 120 min (edge stations at weekend nights); these are only warnings.
- Station names: the "München" prefix is dropped ("München-Pasing" → "Pasing"), "München Hbf" → "Hauptbahnhof", "München Ost" → "Ostbahnhof"; Hbf stops merged into one station (316 → 315).
- Search now accepts "Hbf", "Str.", "Bf", umlaut-free spellings (muenchner) and missing spaces (ostbf). Share links are unaffected (they hold coordinates).
- Next: backlog item 3 (bus feeders).

## 2026-11-26 (more meeting times, Saheel's request)

- 15 time slots instead of 2: Mon–Fri / Saturday / Sunday × morning 8–9, midday 12–13, afternoon 15–16, evening 18–19, night 21–22. The app preselects the slot matching the current time in Munich. Old share links (`weekend-day`) map to Saturday afternoon.
- Cost and politeness: MVV timetable and OpenStreetMap places are now downloaded at most once per week and kept in the free GitHub Actions cache, so nightly code pushes don't hit MVV or Overpass. Build ~15 min on free public-repo runners; site stays a few MB (Pages limit is 1 GB).

## 2026-11-26 (real routes on the map, Saheel's request)

- Saheel did not want straight lines from people to the meeting point; he wants routes like the MVG app.
- Pipeline now keeps, for every station pair, the journey of the median departure: walks and rides with every intermediate stop (MVV has no shapes.txt, so rides follow the stop sequence). Output: `geo.json` (nodes, line names and colours) and `paths/<slot>/<hub>.json`, loaded on demand.
- Map: rides in line colour with white casing, walking as dotted lines in the person's colour, white stop dots where people board and leave, line badges (U6, S8, 19...). Selected card lists each person's lines.
- Idea for later (ask Saheel first, it adds a data source): follow real track geometry from OpenStreetMap railway lines instead of stop-to-stop lines.

## 2026-11-25 (mobile fix, after Saheel's feedback)

- Saheel reported the phone site was hard to use: options off-screen, sections frozen.
- Causes: bottom sheet only gave ~380 px of scroll space and could hide behind the browser bar; station search re-rendered the panel on every key, which closes the phone keyboard; inputs under 16 px made iPhones zoom in.
- New phone layout: map fixed on top (36% of screen), panel below fills the rest and scrolls normally (uses dvh). "Tap the map" enlarges the map and shows a bar with Cancel. Search updates only the suggestion list. After choosing a start point the panel scrolls to the results. Bigger touch targets.
- Rule for future runs: test every UI change with the Playwright iPhone 13 profile (tap, type, scroll to the Share button), not only screenshots.

## 2026-11-25 (version 1)

- Built the data pipeline (`pipeline/build.mjs`): MVV GTFS → stations (rail, S-Bahn, U-Bahn, tram in Munich) → connection scan with transfers (2 min) and footpaths (≤600 m) → median door-to-door minutes over departures every 10 min, for weekday evening and weekend afternoon. Tested on a synthetic feed.
- Built `pipeline/venues.mjs`: cafés, bars and food within 400 m of each station from OpenStreetMap (Overpass).
- Built the app (Vite + TypeScript + MapLibre + OpenFreeMap tiles): people with station search, my location and map tap; fairness ranking with limit; result cards with per-person bars; places nearby; share link; EN/DE; mobile bottom sheet; About & data dialog with attributions and privacy note.
- GitHub Actions workflow builds data and deploys to GitHub Pages on every push and every Monday.
- Next: backlog item 1 (sanity check on real data).
