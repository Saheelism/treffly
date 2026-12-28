import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { makeGtfs } from './make-gtfs.mjs';

const ymd = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10).replace(/-/g, '');
function build(busLast) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'treffly-'));
  makeGtfs(path.join(dir, 'gtfs'), busLast);
  execFileSync('node', ['pipeline/build.mjs', path.join(dir, 'gtfs'), path.join(dir, 'data')], { stdio: 'pipe' });
  const net = JSON.parse(fs.readFileSync(path.join(dir, 'data/network.json')));
  const time = (slot, a, b) => {
    const i = (n) => net.stations.findIndex((s) => s.name === n);
    return fs.readFileSync(path.join(dir, `data/tt-${slot}.bin`))[i(a) * net.stations.length + i(b)];
  };
  return { net, time };
}

test('builds plausible travel times, with a transfer', () => {
  const { net, time } = build();
  assert.equal(net.stations.length, 18);
  assert.equal(net.stops.length, 3);
  const direct = time('weekday-evening', 'Studentenstadt', 'Marienplatz');
  const change = time('weekday-evening', 'Studentenstadt', 'Pasing');
  assert.ok(direct >= 9 && direct <= 25, `direct ${direct}`);
  assert.ok(change > direct && change <= 60, `with transfer ${change}`);
  assert.ok(net.slots.every((s) => s.date >= ymd(0)), 'uses coming days in a normal week');
});

test('uses the last complete day when an operator is missing in the weeks ahead', () => {
  const { net } = build(ymd(-1)); // bus service ends yesterday
  assert.equal(net.stops.length, 3);
  assert.ok(net.slots.every((s) => s.date < ymd(0)), net.slots.map((s) => s.date).join());
});
