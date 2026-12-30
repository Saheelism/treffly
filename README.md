# Treffly

**The fairest place to meet in Munich, by public transport.**

Add where everyone starts. Treffly compares public transport travel times for the whole group and suggests stations where nobody travels much longer than the others, plus cafés, bars and places to eat nearby.

**Live app: [saheelism.github.io/treffly](https://saheelism.github.io/treffly/)** (tap *Show an example with three people* to try it at once)

![Treffly: three routes meet at one station, each about 20 minutes away](public/og-en.png)

English and German, phone and desktop, free, no account. It can be installed as an app and works offline.

## How it works

1. **Timetable to network.** A GitHub Action reads the MVV timetable (GTFS) every week and builds the network for Munich: about 315 rail, U-Bahn, S-Bahn and tram stations as meeting points, and about 1,750 bus stops as extra starting points.
2. **Travel times.** A connection scan finds the earliest arrival between all stations, with a 2-minute transfer time and walks of up to 600 m between stops. It runs for departures every 10 minutes and keeps the median, so typical waiting time is included. This is done for 15 time slots (Mon–Fri, Saturday, Sunday × morning to night).
3. **Fairness.** Nobody travels longer than the chosen limit (default 45 min). Among the stations that pass, the lowest score wins: `longest + 0.5 × (longest − shortest) + 0.01 × total`. The three suggestions are at least 900 m apart.
4. **In the browser.** The site is static. All matching runs on the visitor's device: no server, no accounts, no cookies, no tracking. It also works offline.

## Checks

- Every build compares known trips with expected times (for example Studentenstadt to Marienplatz, about 12 min) and stops the deploy if the data looks wrong (`pipeline/check.mjs`).
- Colours, buttons and labels pass the automatic accessibility check axe (WCAG 2.1 AA) in both languages, on phone and desktop size, before and after a search.
- `npm test` covers the ranking, the share links and the timetable pipeline, using a small made-up feed.

## Limits

- Times come from the planned timetable, not live data, so delays are not included.
- One typical date stands for each day type.
- Walking uses straight-line distance × a detour factor, not real footpaths.

## Data and licences

- Timetable: Münchner Verkehrs- und Tarifverbund GmbH (MVV), GTFS-MVV-Gesamt, CC BY 4.0. Retrieval date and feed version are shown in the app under "About & data".
- Places and map data: © OpenStreetMap contributors, ODbL 1.0. The generated `venues.json` is a derived database and is published under ODbL 1.0.
- Map tiles: OpenFreeMap, © OpenMapTiles.
- Code: MIT.

A project by Saheel Khirodkar (M.Sc. Transportation Systems, TU Munich), developed with AI assistance (Claude Code). Independent, non-commercial and not affiliated with MVV.

## Development

```bash
npm ci
npm test
# build data from an unzipped GTFS feed
node pipeline/build.mjs path/to/gtfs public/data
node pipeline/venues.mjs public/data
npx vite
# redraw the link preview images (needs Playwright and the Inter font)
node pipeline/og-image.mjs
```
