import test from 'node:test';
import assert from 'node:assert/strict';
import { Planner } from '../src/fair.ts';
import { encodeName, parsePeople } from '../src/share.ts';

// Four stations about 7 km apart on a line, so nobody can walk between them.
const stations = [0, 1, 2, 3].map((i) => ({ name: `S${i}`, lat: 48.1, lon: 11.4 + i * 0.1, modes: 'U' }));
const net = { stations, slots: [], walk: { mPerMin: 80, detour: 1.3 } };
const at = (idx) => ({ kind: 'station', idx });
const planner = (rows) => new Planner(net, Uint8Array.from(rows.flat()));

test('prefers equal trips over a short trip for one person', () => {
  const p = planner([[0, 10, 20, 30], [10, 0, 10, 20], [20, 10, 0, 10], [30, 20, 10, 0]]);
  const [best] = p.rank([at(0), at(2)], 45);
  assert.equal(best.idx, 1);
  assert.deepEqual(best.times, [10, 10]);
  assert.equal(best.spread, 0);
});

test('stations within the limit come before those over it', () => {
  // S1: 46 and 46 min (equal, over the limit). S3: 45 and 5 min (unequal, within it).
  const p = planner([[0, 46, 255, 45], [46, 0, 46, 255], [255, 46, 0, 5], [45, 255, 5, 0]]);
  const r = p.rank([at(0), at(2)], 45);
  assert.equal(r[0].idx, 3);
  assert.equal(r[0].withinCap, true);
  assert.equal(r[1].withinCap, false);
});

test('leaves out stations that someone cannot reach', () => {
  const p = planner([[0, 255, 255, 255], [255, 0, 10, 10], [255, 10, 0, 10], [255, 10, 10, 0]]);
  assert.deepEqual(p.rank([at(0), at(2)], 45), []);
});

test('share links keep names with commas, percent signs and other symbols', () => {
  for (const name of ['Anna', 'Müller, Jo', '100%', 'a~b', 'A&B=C', '#1 + 2', 'साहिल']) {
    const hash = `#s=weekday-evening&c=45&p=${encodeName(name)}~48.10000~11.50000,Bo~48.2~11.6`;
    assert.deepEqual(parsePeople(hash), [{ name, lat: 48.1, lon: 11.5 }, { name: 'Bo', lat: 48.2, lon: 11.6 }]);
  }
});

test('share links survive being escaped again, and broken ones are ignored', () => {
  assert.equal(parsePeople('#s=x&p=Anna%7E48.1%7E11.5%2CBo%7E48.2%7E11.6').length, 2);
  assert.deepEqual(parsePeople('#p=Anna~abc~11.5,~~,%E0%A4%A'), []);
  assert.deepEqual(parsePeople(''), []);
});

test('longest trip of the group to every station (for the green area on the map)', () => {
  const p = planner([[0, 10, 20, 255], [10, 0, 10, 20], [20, 10, 0, 10], [255, 20, 10, 0]]);
  assert.deepEqual([...p.longestTo([at(0), at(2)])], [20, 10, 20, Infinity]);
});
