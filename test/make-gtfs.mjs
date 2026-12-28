// Writes a small, made-up GTFS feed for tests: a few Munich stations and one bus line.
// The times are invented; do not use them for travel.
// Usage: node test/make-gtfs.mjs <out-dir> [busLastDate YYYYMMDD]
// With busLastDate the bus line stops running after that day, like the days before a timetable change.
import fs from 'node:fs';
import path from 'node:path';

const S = {
  garching: ['Garching', 48.2494, 11.6522], froettmaning: ['Fröttmaning', 48.2114, 11.6168], studentenstadt: ['Studentenstadt', 48.1833, 11.6081],
  freiheit: ['Münchner Freiheit', 48.1619, 11.5862], odeonsplatz: ['Odeonsplatz', 48.1427, 11.5776], marienplatz: ['Marienplatz', 48.1372, 11.5755],
  sendlinger: ['Sendlinger Tor', 48.1340, 11.5670], harras: ['Harras', 48.1177, 11.5365], pasing: ['München-Pasing', 48.1497, 11.4613],
  laim: ['Laim', 48.1445, 11.5033], hbf: ['München Hbf', 48.1402, 11.5600], ost: ['München Ost', 48.1272, 11.6050],
  giesing: ['Giesing', 48.1108, 11.5960], olympia: ['Olympiazentrum', 48.1794, 11.5554], moosach: ['Moosach', 48.1800, 11.5060],
  westend: ['Schwanthalerhöhe', 48.1337, 11.5409], messe: ['Messestadt West', 48.1336, 11.6910], brudermuehl: ['Brudermühlstraße', 48.1126, 11.5490],
};
const B = { b1: ['Testweg', 48.1905, 11.5800], b2: ['Beispielstraße', 48.1880, 11.5930], b3: ['Musterplatz', 48.1700, 11.5300] };
const LINES = [
  ['U6', 1, 10, ['garching', 'froettmaning', 'studentenstadt', 'freiheit', 'odeonsplatz', 'marienplatz', 'sendlinger', 'harras']],
  ['U3', 1, 10, ['moosach', 'olympia', 'freiheit', 'odeonsplatz', 'marienplatz', 'sendlinger', 'brudermuehl']],
  ['S8', 109, 10, ['pasing', 'laim', 'hbf', 'marienplatz', 'ost']],
  ['U2', 1, 10, ['hbf', 'sendlinger', 'giesing', 'messe']],
  ['U5', 1, 10, ['laim', 'westend', 'hbf', 'odeonsplatz', 'ost']],
  ['999', 3, 20, ['b3', 'olympia', 'b1', 'b2', 'studentenstadt']],
];
const all = { ...S, ...B };
const km = (a, b) => Math.hypot((a[1] - b[1]) * 111, (a[2] - b[2]) * 74);
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10).replace(/-/g, '');
const hms = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(Math.floor(m % 60)).padStart(2, '0')}:00`;

export function makeGtfs(out, busLast) {
  fs.mkdirSync(out, { recursive: true });
  const w = (f, rows) => fs.writeFileSync(path.join(out, f), rows.map((r) => r.join(',')).join('\n') + '\n');
  w('stops.txt', [['stop_id', 'stop_name', 'stop_lat', 'stop_lon', 'location_type', 'parent_station'], ...Object.entries(all).map(([id, s]) => [id, s[0], s[1], s[2], 0, ''])]);
  const cal = ['service_id', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday', 'start_date', 'end_date'];
  w('calendar.txt', [cal, ['rail', 1, 1, 1, 1, 1, 1, 1, day(-30), day(60)], ['bus', 1, 1, 1, 1, 1, 1, 1, day(-30), busLast || day(60)]]);
  w('calendar_dates.txt', [['service_id', 'date', 'exception_type']]);
  w('routes.txt', [['route_id', 'agency_id', 'route_short_name', 'route_long_name', 'route_type', 'route_color'], ...LINES.map((l) => [l[0], l[1] === 3 ? 'bus' : 'rail', l[0], '', l[1], ''])]);
  const trips = [['route_id', 'service_id', 'trip_id']], st = [['trip_id', 'arrival_time', 'departure_time', 'stop_id', 'stop_sequence']];
  for (const [name, type, every, seq] of LINES) for (const dir of [0, 1]) {
    const path_ = dir ? [...seq].reverse() : seq;
    for (let t = 300 + dir * 4; t < 1440; t += every) {
      const id = `${name}-${dir}-${t}`;
      trips.push([name, type === 3 ? 'bus' : 'rail', id]);
      let m = t;
      path_.forEach((s, i) => {
        if (i) m += Math.max(1, Math.round((km(all[path_[i - 1]], all[s]) / (type === 3 ? 20 : 35)) * 60));
        st.push([id, hms(m), hms(m), s, i + 1]);
      });
    }
  }
  w('trips.txt', trips); w('stop_times.txt', st);
  w('feed_info.txt', [['feed_publisher_name', 'feed_version'], ['Test data', 'test']]);
}
if (process.argv[1]?.endsWith('make-gtfs.mjs')) makeGtfs(process.argv[2], process.argv[3]);
