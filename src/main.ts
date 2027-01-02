import type * as ML from 'maplibre-gl';
import './style.css';
import { Planner, type Feed, type Network, type Access, type Person, type Place, type Result, distM } from './fair';
import { encodeName, parsePeople } from './share';
import { dict, detectLang, type Lang } from './i18n';

// ---------- state ----------
// dark enough for white letters (contrast of at least 4.5 to 1)
const COLORS = ['#c63d2d', '#2563eb', '#047857', '#9a5b00', '#7c3aed', '#be2a7b'];
// starting points of the example group: one in the north, one in the west, one in the south
const EXAMPLE: [string, string][] = [['Anna', 'Studentenstadt'], ['Ben', 'Pasing'], ['Carla', 'Giesing']];
const MAX_PEOPLE = 6;
const CAPS = [30, 45, 60];
type VType = 'cafe' | 'bar' | 'food';
type Venue = [string, VType, number, number, number, string, string];

const S = {
  lang: detectLang() as Lang,
  people: [] as Person[],
  nextId: 1,
  slot: 'weekday-evening',
  cap: 45,
  results: [] as Result[],
  reach: null as Float64Array | null, // longest trip of the group to every station
  selected: 0,
  vtype: 'cafe' as VType,
  editing: null as number | null, // person whose start point is being chosen
  picking: null as number | null, // person waiting for a map tap
  query: '',
  planner: null as Planner | null,
  net: null as Network | null,
  tts: new Map<string, Uint8Array>(),
  feeds: new Map<string, Feed | null>(),
  venues: null as Venue[][] | null,
  loadError: false,
};
const t = () => dict[S.lang];
const BASE = import.meta.env.BASE_URL;

// ---------- helpers ----------
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, ' ').trim();
// Search spelling: "ue" = "ü", "Str." = "Straße", "Hbf" = "Hauptbahnhof", "Bf" = "Bahnhof".
const canon = (f: string) => f.replace(/ae/g, 'a').replace(/oe/g, 'o').replace(/ue/g, 'u')
  .replace(/strasse\b/g, 'str').replace(/hauptbahnhof\b/g, 'hbf').replace(/bahnhof\b/g, 'bf');
const searchKeys = new Map<number, string[]>();
function keysOf(i: number, name: string) {
  let k = searchKeys.get(i);
  if (!k) { const f = fold(name); const c = canon(f); k = [f, c, c.replace(/ /g, '')]; searchKeys.set(i, k); }
  return k;
}
const modeBadges = (modes: string) => [...modes].map((m) => `<span class="mode mode-${m}">${m === 'T' ? 'Tram' : m === 'B' ? 'Bus' : m}</span>`).join('');
const color = (p: Person) => COLORS[p.color];
/** White or black letters on a line colour, whichever is easier to read (the U3 orange needs black). */
function inkOn(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => { const v = parseInt(hex.slice(i, i + 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05) >= 4.5 ? '#fff' : '#111';
}
function toast(msg: string) {
  const el = document.getElementById('toast')!;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout((toast as any)._t);
  (toast as any)._t = setTimeout(() => el.classList.remove('show'), 2800);
}
function placeLatLon(p: Place) {
  const c = p.kind === 'station' ? S.net!.stations[p.idx] : p.kind === 'stop' ? S.net!.stops![p.idx] : p;
  return { lat: c.lat, lon: c.lon };
}
function addPerson(name?: string, place: Place | null = null, label = '') {
  if (S.people.length >= MAX_PEOPLE) return null;
  // first colour and first "Person N" that nobody in the group has yet (people can be removed and added again)
  const color = COLORS.findIndex((_, i) => !S.people.some((x) => x.color === i));
  let n = 1;
  while (S.people.some((x) => x.name === `${t().person} ${n}`)) n++;
  const p: Person = { id: S.nextId++, name: name || `${t().person} ${n}`, place, label, color };
  S.people.push(p);
  return p;
}

// ---------- map ----------
// MapLibre is most of the app's size, so it is loaded after the panel is on screen (see initMap at boot).
let maplibregl: typeof ML;
let map: ML.Map | null = null;
// Without WebGL2 (old phones, some locked-down browsers) MapLibre throws. The app then runs without a map.
let mapFailed = false;
let mapReady = false;
// The map credit follows the language; it is swapped when the language changes.
let credit: ML.AttributionControl | null = null;
function setMapCredit() {
  if (!map) return;
  if (credit) map.removeControl(credit);
  credit = new maplibregl.AttributionControl({ compact: true, customAttribution: t().mapCredit });
  map.addControl(credit, 'bottom-right');
  document.getElementById('map')!.setAttribute('aria-label', t().mapLabel);
}
// If the background map can't be loaded, use a plain one so that pins and routes still appear.
const PLAIN_STYLE: ML.StyleSpecification = { version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#eef0f5' } }] };
let plain = false;
function usePlainMap() {
  if (mapReady || plain) return;
  plain = true;
  map?.setStyle(PLAIN_STYLE);
}
const personMarkers = new Map<number, ML.Marker>();
let meetMarker: ML.Marker | null = null;

async function initMap() {
  let m: ML.Map;
  try {
    ({ maplibregl } = await import('./maplib'));
    m = new maplibregl.Map({
      container: 'map',
      style: 'https://tiles.openfreemap.org/styles/positron',
      center: [11.575, 48.137],
      zoom: 11.3,
      attributionControl: false,
    });
  } catch {
    mapFailed = true;
    document.body.classList.add('nomap');
    render();
    return;
  }
  map = m;
  m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
  setMapCredit();
  m.on('error', usePlainMap);
  setTimeout(usePlainMap, 15000);
  m.once('style.load', () => {
    mapReady = true;
    m.addSource('links', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    // walking: dotted line in the person's colour
    m.addLayer({ id: 'walk', type: 'line', source: 'links', filter: ['==', ['get', 'k'], 'walk'], paint: { 'line-color': ['get', 'c'], 'line-width': 4, 'line-dasharray': [0.1, 1.8] }, layout: { 'line-cap': 'round', 'line-join': 'round' } });
    // rides: line colour with a white casing, like a transit map
    m.addLayer({ id: 'ride-casing', type: 'line', source: 'links', filter: ['==', ['get', 'k'], 'ride'], paint: { 'line-color': '#ffffff', 'line-width': 9 }, layout: { 'line-cap': 'round', 'line-join': 'round' } });
    m.addLayer({ id: 'links', type: 'line', source: 'links', filter: ['==', ['get', 'k'], 'ride'], paint: { 'line-color': ['get', 'c'], 'line-width': 5.5 }, layout: { 'line-cap': 'round', 'line-join': 'round' } });
    m.addLayer({ id: 'stops', type: 'circle', source: 'links', filter: ['==', ['get', 'k'], 'stop'], paint: { 'circle-radius': 5, 'circle-color': '#ffffff', 'circle-stroke-color': ['get', 'c'], 'circle-stroke-width': 3 } });
    m.addSource('venues', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    m.addLayer({ id: 'venues', type: 'circle', source: 'venues', paint: { 'circle-radius': 6, 'circle-color': '#1f2a44', 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } });
    // labels need the font files of the background map
    if (m.getStyle().glyphs) m.addLayer({ id: 'venue-labels', type: 'symbol', source: 'venues', minzoom: 14.5, layout: { 'text-field': ['get', 'n'], 'text-size': 12, 'text-offset': [0, 1.1], 'text-anchor': 'top', 'text-font': ['Noto Sans Regular'] }, paint: { 'text-color': '#1f2a44', 'text-halo-color': '#fff', 'text-halo-width': 1.5 } });
    m.addSource('stations', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    m.addLayer({ id: 'stations', type: 'circle', source: 'stations', minzoom: 12, paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 12, 2, 15, 4], 'circle-color': '#9aa4b8' } }, 'walk');
    // soft green glow around every station the whole group reaches within the limit (r = longest trip / limit)
    m.addSource('reach', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    m.addLayer({ id: 'reach', type: 'circle', source: 'reach', paint: {
      'circle-radius': ['interpolate', ['exponential', 2], ['zoom'], 10, 7, 16, 440], // about 700 m around the station
      'circle-color': ['interpolate', ['linear'], ['get', 'r'], 0.5, '#0b7a55', 1, '#7ccfa8'],
      'circle-opacity': 0.3,
      'circle-blur': 0.75,
    } }, 'stations');
    drawStations();
    drawMap(true);
  });
  m.on('click', (e) => {
    if (S.picking == null || !S.planner) return;
    const p = S.people.find((x) => x.id === S.picking);
    stopPicking();
    if (!p) return;
    setPin(p, e.lngLat.lat, e.lngLat.lng);
  });
  m.on('click', 'venues', (e) => {
    const f = e.features?.[0];
    if (f) new maplibregl.Popup({ offset: 10, closeButton: false }).setLngLat((f.geometry as any).coordinates).setHTML(`<strong>${esc(String(f.properties!.n))}</strong>`).addTo(m);
  });
  m.on('mouseenter', 'venues', () => (m.getCanvas().style.cursor = 'pointer'));
  m.on('mouseleave', 'venues', () => (m.getCanvas().style.cursor = ''));
}

function startPicking(id: number) {
  S.picking = id;
  document.body.classList.add('picking');
  document.getElementById('pickmsg')!.textContent = t().tapHint;
  document.getElementById('pickcancel')!.textContent = t().cancel;
  setTimeout(() => map?.resize(), 280);
}
function stopPicking() {
  if (S.picking == null && !document.body.classList.contains('picking')) return;
  S.picking = null;
  document.body.classList.remove('picking');
  setTimeout(() => { map?.resize(); fitView(); }, 280);
}
function afterPlaceSet() {
  if (!isMobile()) return;
  requestAnimationFrame(() => {
    const target = S.results.length ? panel.querySelector('.results') : panel.querySelector('.people .ploc.empty');
    scrollPanelTo(target, 'start');
  });
}

/** Scroll the panel's list to an element. (scrollIntoView would also shift the whole panel when the list is at its top.) */
function scrollPanelTo(el: Element | null, where: 'start' | 'center') {
  const box = panel.querySelector<HTMLElement>('.scroll');
  if (!el || !box) return;
  const a = el.getBoundingClientRect(), b = box.getBoundingClientRect();
  const top = a.top - b.top + box.scrollTop - (where === 'center' ? (b.height - a.height) / 2 : 0);
  scrollGoal = Math.max(0, top);
  box.scrollTo({ top: scrollGoal, behavior: 'smooth' });
  clearTimeout(scrollGoalTimer);
  scrollGoalTimer = setTimeout(() => (scrollGoal = null), 900);
}
/** Where a smooth scroll of the panel is heading; a redraw during it carries on from where it was. */
let scrollGoal: number | null = null;
let scrollGoalTimer = 0;

function setPin(p: Person, lat: number, lon: number) {
  const ns = S.planner!.nearestStation(lat, lon);
  p.place = { kind: 'pin', lat, lon };
  p.label = ns.dist < 2000 ? `${t().near} ${S.net!.stations[ns.idx].name}` : t().pinned;
  if (ns.dist > 1500) toast(t().outside);
  S.editing = null;
  update();
  afterPlaceSet();
}

function drawStations() {
  if (!map || !mapReady || !S.net) return;
  (map.getSource('stations') as ML.GeoJSONSource).setData({ type: 'FeatureCollection', features: S.net.stations.map((s) => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [s.lon, s.lat] } })) });
}

function drawMap(fit = false) {
  if (!map || !mapReady || !S.net) return;
  // people
  const alive = new Set<number>();
  for (const p of S.people) {
    if (!p.place) continue;
    alive.add(p.id);
    const { lat, lon } = placeLatLon(p.place);
    let m = personMarkers.get(p.id);
    if (!m) {
      const el = document.createElement('div');
      el.className = 'pwrap';
      el.innerHTML = '<div class="pmark"><b></b></div>';
      m = new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([lon, lat]).addTo(map);
      personMarkers.set(p.id, m);
    }
    const pin = m.getElement().querySelector<HTMLElement>('.pmark')!;
    pin.style.background = color(p);
    pin.querySelector('b')!.textContent = (p.name.trim()[0] || '?').toUpperCase();
    m.setLngLat([lon, lat]);
  }
  for (const [id, m] of personMarkers) if (!alive.has(id)) { m.remove(); personMarkers.delete(id); }
  // meeting point and links
  const r = S.results[S.selected];
  const feats: any[] = [];
  if (r) {
    const s = S.net.stations[r.idx];
    if (!meetMarker) {
      const el = document.createElement('div');
      el.className = 'meet';
      el.innerHTML = '<span></span>';
      meetMarker = new maplibregl.Marker({ element: el }).setLngLat([s.lon, s.lat]).addTo(map);
    }
    meetMarker.setLngLat([s.lon, s.lat]);
    drawRoutes(r.idx, feats);
  } else if (meetMarker) { meetMarker.remove(); meetMarker = null; }
  if (!r) clearLineBadges();
  (map.getSource('links') as ML.GeoJSONSource).setData({ type: 'FeatureCollection', features: feats });
  // venues
  const vs = r ? currentVenues(r.idx) : [];
  (map.getSource('venues') as ML.GeoJSONSource).setData({ type: 'FeatureCollection', features: vs.map((v) => ({ type: 'Feature', properties: { n: v[0] }, geometry: { type: 'Point', coordinates: [v[3], v[2]] } })) });
  drawReach();
  if (fit) fitView();
}

function drawReach() {
  if (!map || !mapReady || !S.net) return;
  const st = S.net.stations;
  const feats = S.results.length && S.reach ? [...S.reach].flatMap((v, i) => (v <= S.cap + 0.49 ? [{ type: 'Feature' as const, properties: { r: v / S.cap }, geometry: { type: 'Point' as const, coordinates: [st[i].lon, st[i].lat] } }] : [])) : [];
  (map.getSource('reach') as ML.GeoJSONSource).setData({ type: 'FeatureCollection', features: feats });
}

// ---------- routes (lines each person takes) ----------
type Leg = number[]; // [route, node, node, ...]; route -1 = walk
interface Geo { nodes: [number, number, string][]; routes: [string, string, string][] }
let geo: Geo | null = null;
let geoLoading = false;
const pathCache = new Map<string, Leg[][] | 'loading'>();
let lineBadges: ML.Marker[] = [];

function clearLineBadges() { lineBadges.forEach((m) => m.remove()); lineBadges = []; }

/** Which station a person walks to first for a given meeting station, and the walk minutes. */
function bestAccess(p: Place, m: number) {
  const H = S.planner!.H;
  let best: (Access & { total: number }) | null = null;
  for (const a of S.planner!.access(p)) {
    const v = a.idx === m ? 0 : S.planner!.tt[a.idx * H + m];
    if (v === 255) continue;
    const total = a.min + v;
    if (!best || total < best.total) best = { ...a, total };
  }
  return best;
}

/** Legs from a person's start to station m, or null while the data loads. */
function routeFor(p: Person, m: number): { access: number; legs: Leg[] } | null {
  if (!p.place || !S.planner) return null;
  const acc = bestAccess(p.place, m);
  if (!acc) return null;
  if (!geo && !geoLoading) {
    geoLoading = true;
    fetch(`${BASE}data/geo.json`).then((r) => (r.ok ? r.json() : null)).then((g) => { geo = g; render(); drawMap(false); }).catch(() => {});
  }
  // bus ride from the stop to the first station (paths/<slot>/s<chunk>.json, one list per stop)
  let bus: Leg[] = [];
  if (acc.stop !== undefined) {
    const size = S.net!.feedChunk || 100;
    const c = pathFile(`${S.slot}/s${Math.floor(acc.stop / size)}`) as unknown as Leg[][][] | null;
    if (!c) return null;
    bus = c[acc.stop % size]?.[acc.k!] || [];
  }
  if (acc.idx === m) return geo ? { access: acc.idx, legs: bus } : null;
  const c = pathFile(`${S.slot}/${acc.idx}`);
  if (!c || !geo) return null;
  return { access: acc.idx, legs: [...bus, ...(c[m] || [])] };
}

/** A route file, or null while it loads (a redraw follows when it arrives). */
function pathFile(key: string): Leg[][] | null {
  const c = pathCache.get(key);
  if (c === undefined) {
    pathCache.set(key, 'loading');
    fetch(`${BASE}data/paths/${key}.json`).then((r) => (r.ok ? r.json() : [])).then((d) => { pathCache.set(key, d); render(); drawMap(false); }).catch(() => pathCache.delete(key));
    return null;
  }
  return c === 'loading' ? null : c;
}

function drawRoutes(m: number, feats: any[]) {
  if (!map) return;
  clearLineBadges();
  for (const p of S.people) {
    if (!p.place) continue;
    const rt = routeFor(p, m);
    const start = placeLatLon(p.place);
    const pc = color(p);
    if (!rt || !geo) continue;
    const ll = (n: number): [number, number] => [geo!.nodes[n][1], geo!.nodes[n][0]];
    // walk from the starting point to the first station
    const first = rt.legs.length ? rt.legs[0][1] : m;
    const firstLL = ll(first);
    if (Math.abs(firstLL[0] - start.lon) + Math.abs(firstLL[1] - start.lat) > 0.0004) feats.push({ type: 'Feature', properties: { k: 'walk', c: pc }, geometry: { type: 'LineString', coordinates: [[start.lon, start.lat], firstLL] } });
    for (const leg of rt.legs) {
      const [r, ...nodes] = leg;
      const coords = nodes.map(ll);
      if (r < 0) { feats.push({ type: 'Feature', properties: { k: 'walk', c: pc }, geometry: { type: 'LineString', coordinates: coords } }); continue; }
      const [name, , lc] = geo.routes[r] || ['', 'B', '#56607a'];
      feats.push({ type: 'Feature', properties: { k: 'ride', c: lc }, geometry: { type: 'LineString', coordinates: coords } });
      feats.push({ type: 'Feature', properties: { k: 'stop', c: lc }, geometry: { type: 'Point', coordinates: coords[0] } });
      feats.push({ type: 'Feature', properties: { k: 'stop', c: lc }, geometry: { type: 'Point', coordinates: coords[coords.length - 1] } });
      // line name badge in the middle of the ride
      const mid = coords[Math.floor(coords.length / 2)];
      const el = document.createElement('div');
      el.className = 'linebadge';
      el.style.background = lc; el.style.color = inkOn(lc);
      el.textContent = name;
      lineBadges.push(new maplibregl.Marker({ element: el }).setLngLat(mid).addTo(map));
    }
  }
}

/** Short summary of a person's trip for the result card. */
function legChips(p: Person, m: number) {
  const rt = routeFor(p, m);
  if (!rt || !geo) return `<span class="muted small" aria-hidden="true">…</span>`;
  const parts: string[] = [];
  const acc = bestAccess(p.place!, m)!;
  if (acc.walk >= 1) parts.push(`<span class="walkchip" title="${t().walk}"><span aria-hidden="true">🚶 ${Math.round(acc.walk)}′</span><span class="sr">${t().walk} ${t().minutes(Math.round(acc.walk))}</span></span>`);
  for (const leg of rt.legs) {
    if (leg[0] < 0) { parts.push(`<span class="walkchip" title="${t().walk}"><span aria-hidden="true">🚶</span><span class="sr">${t().walk}</span></span>`); continue; }
    const [name, mode, lc] = geo.routes[leg[0]] || ['?', 'B', '#56607a'];
    const label = name || mode;
    parts.push(`<span class="linechip" style="background:${lc};color:${inkOn(lc)}" title="${esc(geo.nodes[leg[1]][2])} → ${esc(geo.nodes[leg[leg.length - 1]][2])}">${esc(label)}</span>`);
  }
  if (!rt.legs.length && acc.walk < 1) return `<span class="muted small">${t().alreadyThere}</span>`;
  return parts.join('<span class="arrow" aria-hidden="true">›</span>');
}

function fitView() {
  if (!map) return;
  const pts: [number, number][] = [];
  for (const p of S.people) if (p.place) { const { lat, lon } = placeLatLon(p.place); pts.push([lon, lat]); }
  const r = S.results[S.selected];
  if (r) {
    const s = S.net!.stations[r.idx]; pts.push([s.lon, s.lat]);
    if (geo) for (const p of S.people) { const rt = p.place ? routeFor(p, r.idx) : null; rt?.legs.forEach((l) => l.slice(1).forEach((n) => pts.push([geo!.nodes[n][1], geo!.nodes[n][0]]))); }
  }
  if (!pts.length) return;
  const b = new maplibregl.LngLatBounds(pts[0], pts[0]);
  pts.forEach((p) => b.extend(p));
  map.fitBounds(b, { padding: isMobile() ? { top: 40, bottom: 40, left: 36, right: 36 } : { top: 80, bottom: 80, left: 460, right: 80 }, maxZoom: 14.5, duration: 700 });
}

function currentVenues(idx: number): Venue[] {
  return (S.venues?.[idx] || []).filter((v) => v[1] === S.vtype);
}

// ---------- compute ----------
function compute() {
  const ready = S.people.filter((p) => p.place);
  if (!S.planner || ready.length < 2 || ready.length !== S.people.length) { S.results = []; S.reach = null; return; }
  const before = S.results[S.selected]?.idx;
  S.results = S.planner.rank(ready.map((p) => p.place!), S.cap);
  S.reach = S.planner.longestTo(ready.map((p) => p.place!));
  // stay on the chosen station if it is still suggested, otherwise show the best one
  S.selected = Math.max(0, S.results.findIndex((x) => x.idx === before));
}

async function loadSlot(id: string) {
  if (!S.tts.has(id)) {
    const res = await fetch(`${BASE}data/tt-${id}.bin`);
    if (!res.ok) throw new Error('tt');
    S.tts.set(id, new Uint8Array(await res.arrayBuffer()));
  }
  const F = S.net!.stops?.length || 0, K = S.net!.feedK || 0;
  if (F && K && !S.feeds.has(id)) {
    // bus stops: optional, the app still works with stations only if this file is missing
    const res = await fetch(`${BASE}data/fd-${id}.bin`).catch(() => null);
    const buf = res?.ok ? await res.arrayBuffer() : null;
    S.feeds.set(id, buf && buf.byteLength === F * K * 3 ? { hub: new Uint16Array(buf, 0, F * K), min: new Uint8Array(buf, F * K * 2, F * K), k: K } : null);
  }
  if (S.slot === id) S.planner = new Planner(S.net!, S.tts.get(id)!, S.feeds.get(id) || null);
}

// ---------- share links ----------
function writeHash() {
  if (!S.net) return;
  const ps = S.people.filter((p) => p.place).map((p) => {
    const { lat, lon } = placeLatLon(p.place!);
    // Only a stop is shared: the bus stop someone picked from the list, otherwise the nearest station (never a map pin).
    const s = p.place!.kind === 'stop' ? S.net!.stops![p.place!.idx] : S.net!.stations[S.planner!.nearestStation(lat, lon).idx];
    return `${encodeName(p.name)}~${s.lat.toFixed(5)}~${s.lon.toFixed(5)}`;
  });
  const h = `s=${S.slot}&c=${S.cap}${ps.length ? `&p=${ps.join(',')}` : ''}`;
  history.replaceState(null, '', `#${h}`);
}
function readHash() {
  const q = new URLSearchParams(location.hash.slice(1));
  const legacy: Record<string, string> = { 'weekend-day': 'saturday-afternoon' }; // links from the first version
  const qs = legacy[q.get('s') || ''] || q.get('s');
  if (qs && S.net!.slots.some((s) => s.id === qs)) S.slot = qs;
  if (q.get('c') && CAPS.includes(+q.get('c')!)) S.cap = +q.get('c')!;
  for (const { name, lat, lon } of parsePeople(location.hash).slice(0, MAX_PEOPLE)) {
    const ns = S.planner!.nearestStation(lat, lon);
    const stop = ns.dist > 15 ? nearestStop(lat, lon) : null;
    if (stop) addPerson(name, { kind: 'stop', idx: stop.idx }, S.net!.stops![stop.idx].name);
    else addPerson(name, { kind: 'station', idx: ns.idx }, S.net!.stations[ns.idx].name);
  }
  return S.people.length > 0;
}

/** The bus stop at a shared position (within 15 m), if any. */
function nearestStop(lat: number, lon: number) {
  let best: { idx: number; d: number } | null = null;
  (S.net!.stops || []).forEach((s, i) => { const d = distM(lat, lon, s.lat, s.lon); if (d < 15 && (!best || d < best.d)) best = { idx: i, d }; });
  return best as { idx: number; d: number } | null;
}

// ---------- render ----------
const panel = document.getElementById('panel')!;
let focusPicker = false;
const isMobile = () => window.innerWidth < 760;

/** Where keyboard focus goes after the next render (set by actions that remove the focused element). */
let focusAfter: string | null = null;
/** A selector that finds the same control again after the panel is redrawn. */
function focusKey(el: Element | null): string | null {
  if (!(el instanceof HTMLElement) || !panel.contains(el)) return null;
  if (el.classList.contains('pname')) return `.pname[data-id="${el.dataset.id}"]`;
  if (el.matches('.picker input')) return '.picker input';
  if (!el.dataset.act) return null;
  return ['act', 'v', 'id'].filter((k) => el.dataset[k] !== undefined).map((k) => `[data-${k}="${el.dataset[k]}"]`).join('');
}
/** Tell screen readers about a change (results, search matches) without moving focus. */
function say(msg: string) {
  const el = document.getElementById('live')!;
  el.textContent = '';
  setTimeout(() => (el.textContent = msg), 60);
}

function render() {
  const T = t();
  const key = focusAfter || focusKey(document.activeElement);
  focusAfter = null;
  document.documentElement.lang = S.lang;
  if (!S.net) {
    panel.innerHTML = `<div class="brand"><img class="logo" src="${BASE}icons/icon.svg" alt="" /><div><h1>Treffly</h1><p class="tag">${T.tagline}</p></div></div><p class="muted pad">${S.loadError ? T.loadError : T.loading}</p>`;
    return;
  }
  const allSet = S.people.length >= 2 && S.people.every((p) => p.place);
  const r = S.results;
  // the panel is redrawn as a whole: keep the list where it was scrolled to
  const scrolled = panel.querySelector('.scroll')?.scrollTop ?? 0;
  panel.innerHTML = `
    <header class="brand">
      <img class="logo" src="${BASE}icons/icon.svg" alt="" />
      <div><h1>Treffly</h1><p class="tag">${T.tagline}</p></div>
      <div class="lang" role="group" aria-label="${T.langLabel}">
        <button data-act="lang" data-v="en" class="${S.lang === 'en' ? 'on' : ''}" aria-pressed="${S.lang === 'en'}">EN</button><button data-act="lang" data-v="de" class="${S.lang === 'de' ? 'on' : ''}" aria-pressed="${S.lang === 'de'}">DE</button>
      </div>
    </header>
    <div class="scroll">
      ${mapFailed ? `<p class="warn">${T.noMap}</p>` : ''}
      <section>
        <h2>${T.who}</h2>
        <ul class="people">${S.people.map(personRow).join('')}</ul>
        ${S.people.length < MAX_PEOPLE ? `<button class="add" data-act="add"><span>+</span>${T.addPerson}</button>` : ''}
      </section>
      <section class="results">
        ${!allSet ? `<p class="hint">${S.people.length < 2 ? T.needTwo : T.needPlaces}</p>${S.people.some((p) => p.place) ? '' : `<button class="example" data-act="example">${T.example}</button>`}` : resultsHtml()}
      </section>
      <section>
        <h2>${T.when}</h2>
        ${whenHtml()}
        <h3>${T.maxTime}</h3>
        <div class="seg small" role="group" aria-label="${T.maxTime}">${CAPS.map((c) => `<button data-act="cap" data-v="${c}" class="${S.cap === c ? 'on' : ''}" aria-pressed="${S.cap === c}">${c} ${T.min}</button>`).join('')}</div>
      </section>
      <footer><div class="links"><button class="link" data-act="about">${T.about}</button>${installPrompt ? `<span>·</span><button class="link" data-act="install">${T.install}</button>` : ''}</div><span>${T.credit}</span></footer>
    </div>`;
  panel.querySelector('.scroll')!.scrollTop = scrolled;
  if (scrollGoal !== null) panel.querySelector('.scroll')!.scrollTo({ top: scrollGoal, behavior: 'smooth' });
  const inp = panel.querySelector<HTMLInputElement>('.picker input');
  if (inp && focusPicker) { focusPicker = false; inp.focus({ preventScroll: true }); scrollPanelTo(inp, 'center'); }
  else if (key) panel.querySelector<HTMLElement>(key)?.focus({ preventScroll: true });
}

function personRow(p: Person) {
  const T = t();
  const editing = S.editing === p.id;
  return `<li class="person ${editing ? 'editing' : ''}" style="--c:${color(p)}">
    <div class="row">
      <span class="avatar" aria-hidden="true">${esc((p.name.trim()[0] || '?').toUpperCase())}</span>
      <div class="pinfo">
        <input class="pname" data-id="${p.id}" value="${esc(p.name)}" aria-label="${T.rename}" maxlength="24" />
        <button class="ploc ${p.place ? '' : 'empty'}" data-act="edit" data-id="${p.id}" aria-expanded="${editing}"${p.place ? ` aria-label="${esc(T.startOf(p.name.trim() || T.person, p.label))}"` : ''}>${p.place ? esc(p.label) : T.noLocation}</button>
      </div>
      ${S.people.length > 1 ? `<button class="x" data-act="remove" data-id="${p.id}" aria-label="${T.remove}: ${esc(p.name.trim() || T.person)}">×</button>` : ''}
    </div>
    ${editing ? pickerHtml(p) : ''}
  </li>`;
}

function suggestions(pid: number) {
  const q = fold(S.query);
  if (q.length < 2) return '';
  const qs = [q, canon(q), canon(q).replace(/ /g, '')];
  // stations first, then bus stops (search index H + i); stations win when equally good
  const H = S.net!.stations.length;
  const all = [...S.net!.stations.map((s) => ({ name: s.name, modes: s.modes })), ...(S.planner?.feed ? S.net!.stops || [] : []).map((s) => ({ name: s.name, modes: 'B' }))];
  let sug: { i: number; s: number }[] = [];
  all.forEach((st, i) => {
    let best = Infinity;
    for (const f of keysOf(i, st.name)) for (const v of qs) {
      const pos = f.indexOf(v);
      if (pos >= 0) best = Math.min(best, pos === 0 ? 0 : f.includes(' ' + v) ? 1 : 2 + pos / 100);
    }
    if (best < Infinity) sug.push({ i, s: best + (i >= H ? 0.5 : 0) });
  });
  sug.sort((a, b) => a.s - b.s || all[a.i].name.length - all[b.i].name.length);
  sug = sug.slice(0, 6);
  return sug.map((x) => `<li><button data-act="choose" data-id="${pid}" data-v="${x.i}"><span>${esc(all[x.i].name)}</span><span class="modes">${modeBadges(all[x.i].modes)}</span></button></li>`).join('');
}

function pickerHtml(p: Person) {
  const T = t();
  return `<div class="picker">
    <input type="search" placeholder="${T.searchPh}" value="${esc(S.query)}" data-id="${p.id}" autocomplete="off" enterkeyhint="search" aria-label="${esc(T.searchLabel(p.name.trim() || T.person))}" aria-controls="sug-${p.id}" />
    <ul class="sug" id="sug-${p.id}">${suggestions(p.id)}</ul>
    <div class="pick-actions">
      <button data-act="geo" data-id="${p.id}"><span aria-hidden="true">◎</span> ${T.myLocation}</button>
      ${!mapFailed ? `<button data-act="tap" data-id="${p.id}"><span aria-hidden="true">⌖</span> ${T.pickMap}</button>` : ''}
      <button class="link" data-act="cancel">${T.cancel}</button>
    </div>
  </div>`;
}

function resultsHtml() {
  const T = t();
  const r = S.results;
  if (!r.length) return `<p class="hint">${T.outside}</p>`;
  const over = !r[0].withinCap;
  const ready = S.people.filter((p) => p.place);
  const sel = r[S.selected];
  const st = S.net!.stations;
  const maxBar = Math.max(...r.flatMap((x) => x.times), 1);
  const vs = currentVenues(sel.idx);
  return `
    <h2>${T.results}</h2>
    ${over ? `<p class="warn">${T.overCap(S.cap)}</p>` : ''}
    <div class="cards">
      ${r.map((x, i) => `<button class="card ${i === S.selected ? 'on' : ''}" data-act="sel" data-v="${i}" aria-pressed="${i === S.selected}">
        <div class="ctop"><span class="rank">${i + 1}</span><span class="cname">${esc(st[x.idx].name)}</span><span class="modes">${modeBadges(st[x.idx].modes)}</span></div>
        <div class="bars">${ready.map((p, k) => `<div class="bar"><span class="who" style="background:${color(p)}" aria-hidden="true">${esc((p.name.trim()[0] || '?').toUpperCase())}</span><span class="sr">${esc(p.name.trim() || T.person)}:</span><span class="track" aria-hidden="true"><span style="width:${Math.max(6, (x.times[k] / maxBar) * 100)}%;background:${color(p)}"></span></span><span class="mins">${T.minutes(x.times[k])}</span></div>`).join('')}</div>
        ${i === S.selected ? `<div class="legs">${ready.map((p) => `<div class="legrow"><span class="who" style="background:${color(p)}" aria-hidden="true">${esc((p.name.trim()[0] || '?').toUpperCase())}</span><span class="sr">${esc(p.name.trim() || T.person)}:</span><span class="chips2">${legChips(p, x.idx)}</span></div>`).join('')}</div>` : ''}
        <p class="why${x.withinCap ? (whyBest(x).length ? '' : ' plain') : ' over'}">${esc(whyLine(x, i, ready))}</p>
        <div class="csum">${x.withinCap ? `<b>${T.everyone(x.max)}</b>` : `${T.longest} <b>${T.minutes(x.max)}</b>`} · ${T.gap} ${T.minutes(x.spread)}</div>
      </button>`).join('')}
    </div>
    ${!mapFailed && reachCount() ? `<p class="reach"><span class="swatch" aria-hidden="true"></span>${T.reach(reachCount(), S.cap)}</p>` : ''}
    <h2 class="places-h">${T.places} <span class="muted">· ${esc(st[sel.idx].name)}</span></h2>
    <div class="chips" role="group" aria-label="${T.places}">${(['cafe', 'bar', 'food'] as VType[]).map((v) => `<button data-act="vtype" data-v="${v}" class="${S.vtype === v ? 'on' : ''}" aria-pressed="${S.vtype === v}">${T[v]}</button>`).join('')}</div>
    ${vs.length ? `<ul class="venues">${vs.map((v) => `<li><button data-act="venue" data-lat="${v[2]}" data-lon="${v[3]}"><span class="vn">${esc(v[0])}</span><span class="vd">${v[5] ? `<i>${esc(v[5].split(';')[0].replace(/_/g, ' '))}</i> · ` : ''}${v[4]} m</span></button><a href="https://www.openstreetmap.org/?mlat=${v[2]}&mlon=${v[3]}#map=19/${v[2]}/${v[3]}" target="_blank" rel="noopener" aria-label="${T.openMap}: ${esc(v[0])}">↗</a></li>`).join('')}</ul>` : `<p class="muted">${S.venues ? T.noPlaces : '…'}</p>`}
    <button class="share" data-act="share">${T.share}</button>`;
}

/** Why a suggestion is on the list, in a few words (compared with the other suggestions). */
function whyLine(x: Result, i: number, ready: Person[]) {
  const T = t();
  const r = S.results;
  if (!x.withinCap) {
    const k = x.times.indexOf(x.max);
    return T.whyOver(ready[k]?.name.trim() || T.person, x.max - S.cap);
  }
  const parts = whyBest(x).map((k) => T.why[k]);
  if (!parts.length) return i === 0 ? T.whyBalance : T.whyMore(x.max - r[0].max);
  const s = parts.join(' · ');
  return s[0].toUpperCase() + s.slice(1);
}
/** Where this suggestion is the best of the list: shortest longest trip, most even trips, least travel in total. */
function whyBest(x: Result) {
  const r = S.results;
  const best = (f: (o: Result) => number) => r.every((o) => !o.withinCap || f(x) <= f(o));
  return (['max', 'even', 'total'] as const).filter((k) => best(k === 'max' ? (o) => o.max : k === 'even' ? (o) => o.spread : (o) => o.total));
}
const reachCount = () => (S.reach ? [...S.reach].filter((v) => v <= S.cap + 0.49).length : 0);

const DAY_IDS = ['weekday', 'saturday', 'sunday'];
const TIME_IDS = ['morning', 'midday', 'afternoon', 'evening', 'night'];
const slotParts = () => { const [d, tm] = S.slot.split('-'); return { d, tm }; };
function whenHtml() {
  const T = t();
  const { d, tm } = slotParts();
  const has = (id: string) => S.net!.slots.some((s) => s.id === id);
  return `<div class="seg" role="group" aria-label="${T.dayLabel}">${DAY_IDS.filter((x) => has(`${x}-${tm}`) || TIME_IDS.some((y) => has(`${x}-${y}`))).map((x) => `<button data-act="day" data-v="${x}" class="${d === x ? 'on' : ''}" aria-pressed="${d === x}">${T.days[x]}</button>`).join('')}</div>
    <div class="times" role="group" aria-label="${T.timeLabel}">${TIME_IDS.filter((y) => has(`${d}-${y}`)).map((y) => `<button data-act="time" data-v="${y}" class="${tm === y ? 'on' : ''}" aria-pressed="${tm === y}"><b>${T.times[y]}</b><span>${T.timeHints[y]}</span></button>`).join('')}</div>`;
}
/** Slot that fits the current day and time in Munich. */
function slotForNow(): string {
  const now = new Date();
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', weekday: 'short', hour: 'numeric', hour12: false }).formatToParts(now);
  const wd = parts.find((p) => p.type === 'weekday')?.value || 'Mon';
  const h = Number(parts.find((p) => p.type === 'hour')?.value || 18);
  const d = wd === 'Sat' ? 'saturday' : wd === 'Sun' ? 'sunday' : 'weekday';
  const tm = h < 11 ? 'morning' : h < 14 ? 'midday' : h < 17 ? 'afternoon' : h < 20 ? 'evening' : 'night';
  const id = `${d}-${tm}`;
  return S.net!.slots.some((s) => s.id === id) ? id : S.net!.slots[0].id;
}

function aboutHtml() {
  const T = t();
  const n = S.net!;
  const seen = new Set<string>();
  const slot = n.slots.filter((s) => !seen.has(s.day) && seen.add(s.day)).map((s) => `${T.days[s.day]}: ${s.date.slice(6, 8)}.${s.date.slice(4, 6)}.${s.date.slice(0, 4)}`).join(' · ');
  return `<form method="dialog">
    <h2 id="about-title">${T.aboutTitle}</h2><p>${T.aboutBody}</p>
    <h3>${T.privacyTitle}</h3><p>${T.privacyBody}</p>
    <h3>${T.dataTitle}</h3>
    <ul>
      <li>${T.timetable}: ${esc(n.source)}, <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>. ${S.lang === 'de' ? 'Abgerufen am' : 'Retrieved'} ${esc(n.retrieved)}${n.feedVersion ? `, ${S.lang === 'de' ? 'Version' : 'version'} ${esc(n.feedVersion)}` : ''}. ${slot}</li>
      <li>${S.lang === 'de' ? 'Orte und Karte' : 'Places and map data'}: © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>, ODbL. ${S.lang === 'de' ? 'Kartendarstellung' : 'Map tiles'}: <a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a>, © <a href="https://openmaptiles.org" target="_blank" rel="noopener">OpenMapTiles</a>.</li>
      <li>${S.lang === 'de' ? 'Von' : 'Made by'} <a href="https://saheelism.github.io/" target="_blank" rel="noopener">Saheel Khirodkar</a></li>
      <li>${S.lang === 'de' ? 'Quellcode' : 'Source code'}: <a href="https://github.com/Saheelism/treffly" target="_blank" rel="noopener">github.com/Saheelism/treffly</a> (MIT)</li>
    </ul>
    <p class="muted">${S.lang === 'de' ? 'Treffly ist ein unabhängiges, nicht-kommerzielles Projekt und steht in keiner Verbindung zum MVV.' : 'Treffly is an independent, non-commercial project and is not affiliated with MVV.'}</p>
    <button class="share">${T.close}</button>
  </form>`;
}

// ---------- update cycle ----------
let lastSaid = '';
function update(fit = true) {
  compute();
  const r = S.results[0];
  const msg = r ? (r.withinCap ? t().resultsSaid : t().overSaid)(S.net!.stations[r.idx].name, r.max) : '';
  if (msg && msg !== lastSaid) say(msg);
  lastSaid = msg;
  render();
  drawMap(fit);
  writeHash();
}

// ---------- events ----------
panel.addEventListener('click', async (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
  if (!b) return;
  const act = b.dataset.act!, id = Number(b.dataset.id), v = b.dataset.v!;
  const p = S.people.find((x) => x.id === id);
  switch (act) {
    case 'lang': S.lang = v as Lang; setMapCredit(); try { localStorage.setItem('treffly-lang', S.lang); } catch {} S.people.forEach((x) => { if (x.place?.kind === 'pin') { const ns = S.planner!.nearestStation(x.place.lat, x.place.lon); x.label = `${t().near} ${S.net!.stations[ns.idx].name}`; } }); render(); return;
    case 'add': { const np = addPerson(); if (np) { S.editing = np.id; S.query = ''; focusPicker = true; } render(); return; }
    case 'example':
      S.people = []; S.editing = null; focusAfter = '.card.on';
      for (const [name, station] of EXAMPLE) { const idx = S.net!.stations.findIndex((s) => s.name === station); if (idx >= 0) addPerson(name, { kind: 'station', idx }, station); }
      update(); afterPlaceSet(); return;
    case 'remove': S.people = S.people.filter((x) => x.id !== id); if (S.editing === id) S.editing = null; focusAfter = '[data-act="add"]'; update(); return; // after a removal there is always room to add someone
    case 'edit': S.editing = S.editing === id ? null : id; S.query = ''; focusPicker = S.editing != null; render(); return;
    case 'cancel': focusAfter = S.editing != null ? `.ploc[data-id="${S.editing}"]` : null; S.editing = null; stopPicking(); render(); return;
    case 'choose': if (p) {
      const i = +v, H = S.net!.stations.length;
      p.place = i < H ? { kind: 'station', idx: i } : { kind: 'stop', idx: i - H };
      p.label = i < H ? S.net!.stations[i].name : S.net!.stops![i - H].name;
      S.editing = null; S.query = ''; focusAfter = `.ploc[data-id="${p.id}"]`; update(); afterPlaceSet();
    } return;
    case 'geo':
      if (!p) return;
      if (!navigator.geolocation) { toast(t().geoError); return; }
      toast(t().locating);
      navigator.geolocation.getCurrentPosition((pos) => setPin(p, pos.coords.latitude, pos.coords.longitude), () => toast(t().geoError), { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 });
      return;
    case 'tap': startPicking(id); return;
    case 'day': case 'time': {
      const { d, tm } = slotParts();
      let id = act === 'day' ? `${v}-${tm}` : `${d}-${v}`;
      if (!S.net!.slots.some((x) => x.id === id)) id = S.net!.slots.find((x) => x.id.startsWith(act === 'day' ? v : d))?.id || S.slot;
      const old = S.slot;
      S.slot = id;
      try { await loadSlot(id); } catch { if (S.slot === id) { S.slot = old; toast(t().loadError); } return; }
      if (S.slot === id) update(false); // skip if another time was tapped meanwhile
      return;
    }
    case 'cap': S.cap = +v; update(false); return;
    case 'sel': S.selected = +v; render(); drawMap(true); if (isMobile()) scrollPanelTo(panel.querySelector('.places-h'), 'start'); return;
    case 'vtype': S.vtype = v as VType; render(); drawMap(false); return;
    case 'venue': map?.flyTo({ center: [+b.dataset.lon!, +b.dataset.lat!], zoom: 16.5, duration: 800 }); return;
    case 'share': await share(); return;
    case 'install': {
      const ev = installPrompt; installPrompt = null; render();
      if (ev) { await ev.prompt(); await ev.userChoice.catch(() => null); }
      return;
    }
    case 'about': { const d = document.getElementById('about') as HTMLDialogElement; d.innerHTML = aboutHtml(); d.showModal(); return; }
  }
});
panel.addEventListener('input', (e) => {
  const el = e.target as HTMLInputElement;
  if (el.classList.contains('pname')) {
    const p = S.people.find((x) => x.id === Number(el.dataset.id));
    if (p) { p.name = el.value; const av = el.closest('.person')?.querySelector('.avatar'); if (av) av.textContent = (p.name.trim()[0] || '?').toUpperCase(); drawMap(false); writeHash(); }
  } else if (el.type === 'search') {
    S.query = el.value;
    const ul = el.parentElement!.querySelector('.sug')!;
    ul.innerHTML = suggestions(Number(el.dataset.id));
    clearTimeout(sayTimer);
    if (fold(S.query).length >= 2) sayTimer = setTimeout(() => say(t().sugCount(ul.children.length)), 700);
  }
});
let sayTimer = 0;
panel.addEventListener('change', (e) => { if ((e.target as HTMLElement).classList.contains('pname')) render(); });
panel.addEventListener('keydown', (e) => {
  const el = e.target as HTMLInputElement;
  if (el.type === 'search' && e.key === 'Enter') { const first = panel.querySelector<HTMLButtonElement>('.sug button'); first?.click(); return; }
  if (e.key === 'Escape' && S.editing != null) { focusAfter = `.ploc[data-id="${S.editing}"]`; S.editing = null; render(); return; }
  // up and down move through the search matches (starting from the search field) and through the result cards
  const list = el.closest('.picker') ? [panel.querySelector<HTMLElement>('.picker input')!, ...panel.querySelectorAll<HTMLElement>('.sug button')]
    : el.classList.contains('card') ? [...panel.querySelectorAll<HTMLElement>('.card')] : null;
  const keys = el.type === 'search' ? ['ArrowDown', 'ArrowUp'] : ['ArrowDown', 'ArrowUp', 'Home', 'End']; // Home/End stay for the text field
  if (!list || !keys.includes(e.key)) return;
  const i = list.indexOf(el);
  if (i < 0) return;
  const j = e.key === 'Home' ? 0 : e.key === 'End' ? list.length - 1 : Math.min(list.length - 1, Math.max(0, i + (e.key === 'ArrowDown' ? 1 : -1)));
  e.preventDefault();
  list[j].focus();
});
// Escape also ends "tap the map"
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || S.picking == null) return;
  const id = S.picking;
  stopPicking(); render();
  panel.querySelector<HTMLElement>(`[data-act="tap"][data-id="${id}"]`)?.focus();
});

/** The page address without ?lang, plus de/ for German link previews, plus the group. */
function shareUrl() {
  const root = location.origin + location.pathname.replace(/[^/]*$/, '');
  return `${root}${S.lang === 'de' ? 'de/' : ''}${location.hash}`;
}

async function share() {
  writeHash();
  const r = S.results[S.selected];
  const name = r ? S.net!.stations[r.idx].name : '';
  const text = r ? `${t().shareText} ${name} (${t().everyone(r.max)})` : 'Treffly';
  const url = shareUrl();
  if (navigator.share && window.innerWidth < 760) {
    try { await navigator.share({ title: 'Treffly', text, url }); return; } catch { /* cancelled */ }
  }
  try { await navigator.clipboard.writeText(`${text}\n${url}`); toast(t().copied); } catch { prompt('Copy this link', url); }
}

document.getElementById('pickcancel')!.addEventListener('click', () => { stopPicking(); render(); });

// ---------- install & offline ----------
// Browsers that support it (Chrome, Edge, Android) offer "Install app"; iPhone users use Share › Add to Home Screen.
type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<unknown> };
let installPrompt: InstallEvent | null = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installPrompt = e as InstallEvent; render(); });
window.addEventListener('appinstalled', () => { installPrompt = null; render(); });
// The service worker only caches this site's own files for offline use; nothing is sent anywhere.
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`${BASE}sw.js`).catch(() => {});
    // On the first visit the worker starts after the data has loaded: tell it which files to keep.
    navigator.serviceWorker.ready.then((reg) => {
      const urls = performance.getEntriesByType('resource').map((e) => e.name).filter((u) => u.startsWith(new URL(`${BASE}data/`, location.href).href));
      reg.active?.postMessage({ keep: urls });
    });
  });
}

// ---------- boot ----------
// ?lang=de from a German share link has been read by detectLang; drop it so the address stays clean.
if (location.search) history.replaceState(null, '', location.pathname + location.hash);
render();
initMap();
(async () => {
  try {
    const res = await fetch(`${BASE}data/network.json`);
    if (!res.ok) throw new Error('net');
    S.net = await res.json();
    S.slot = slotForNow();
    await loadSlot(S.slot);
    if (!readHash()) { addPerson(); addPerson(); }
    else await loadSlot(S.slot);
    drawStations();
    update(true);
    fetch(`${BASE}data/venues.json`).then((r) => (r.ok ? r.json() : null)).then((v) => { if (v) { S.venues = v.venues; render(); drawMap(false); } }).catch(() => {});
  } catch {
    S.loadError = true;
    render();
  }
})();

// keep distM referenced for tree-shaking clarity
void distM;

// A pasted share link on an open page only changes the hash; reload so it is read fresh.
window.addEventListener('hashchange', () => location.reload());
