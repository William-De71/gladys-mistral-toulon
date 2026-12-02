import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

import {
  fold,
  slug,
  lineOf,
  byLine,
  groupStops,
  findLine,
  findStop,
  searchStops,
  gtfsDate,
  createNetwork,
  MODES,
} from '../src/network.js';
import { readGtfs } from '../src/gtfs.js';
import { createMistralClient } from '../src/mistral-api.js';
import { createStore } from '../src/store.js';
import { newDaySince } from '../src/time.js';
import {
  GTFS_ZIP,
  NOW,
  TZ,
  LAST_MODIFIED,
  fakeMistral,
  GTFS_URL,
  TRIP_UPDATES_URL,
  ALERTS_URL,
  storePath,
  silent,
} from './helpers/fixtures.js';

const reference = await readGtfs(GTFS_ZIP);
const lines = reference.routes.map(lineOf).sort(byLine);
const stops = groupStops(reference.stops, reference.linesByStop);

test('names folded for comparisons, slugs for the ids', () => {
  assert.equal(fold('Gare Routière (Toulon)'), 'gare routiere toulon');
  assert.equal(fold("Pin D'Alep - Pt Escaillon"), 'pin d alep pt escaillon');
  assert.equal(slug('Gare Routière (Toulon)'), 'gare-routiere-toulon');
  assert.equal(gtfsDate(NOW, TZ), '20261202');
});

test('lines: route id, public name, mode and colour; buses, then boats, then the cable car', () => {
  assert.deepEqual(
    lines.find((line) => line.id === '0001'),
    {
      id: '0001',
      // "0001" reads "1".
      name: '1',
      longName: 'Hôpital Ste Musse / Coupiane -  Beaucaire / Cordeille',
      mode: MODES.BUS,
      color: '#003893',
    },
  );
  assert.equal(lines.length, 29);
  assert.deepEqual(
    lines.slice(0, 4).map((line) => [line.id, line.name, line.mode]),
    [
      ['0001', '1', 'bus'],
      ['0002', '2', 'bus'],
      ['0003', '3', 'bus'],
      ['0006', '6', 'bus'],
    ],
  );
  assert.deepEqual(
    lines.slice(-4).map((line) => [line.id, line.mode]),
    [
      ['8M', 'boat'],
      ['18M', 'boat'],
      ['28M', 'boat'],
      ['T', 'cable'],
    ],
  );
});

test('a line is typed the way users read it', () => {
  const id = (typed) => findLine(lines, typed)?.id ?? null;
  assert.equal(id('1'), '0001');
  assert.equal(id('01'), '0001');
  assert.equal(id('0001'), '0001');
  assert.equal(id('ligne 1'), '0001');
  assert.equal(id('bus 39'), '0039');
  assert.equal(id('11B'), '011B');
  assert.equal(id('u'), 'U');
  assert.equal(id('8M'), '8M');
  assert.equal(id('bateau 8'), '8M');
  assert.equal(id('Bateau-bus 18M'), '18M');
  assert.equal(id('boat 28'), '28M');
  assert.equal(id('téléphérique'), 'T');
  assert.equal(id('Faron'), 'T');
  assert.equal(id('T'), 'T');
  // No boat 1, no line 5.
  assert.equal(id('bateau 1'), null);
  assert.equal(id('5'), null);
  assert.equal(id(''), null);
});

test('stops: the platforms of one name in one place, their codes and lines', () => {
  assert.equal(stops.length, 548);
  const liberte = stops.find((stop) => stop.name === 'Liberté');
  assert.deepEqual(liberte, {
    code: 'liberte',
    name: 'Liberté',
    ids: ['TOLIBI', 'TOLIBN', 'TOLIBS'],
    platforms: ['TOLIBI', 'TOLIBN', 'TOLIBS'],
    lines: liberte.lines,
    lat: liberte.lat,
    lon: liberte.lon,
  });
  assert.ok(liberte.lines.includes('0001') && liberte.lines.includes('0039'));
  assert.ok(Math.abs(liberte.lat - 43.125) < 0.01 && Math.abs(liberte.lon - 5.93) < 0.01);
  // Every code is unique; a name in two places makes two stops.
  assert.equal(new Set(stops.map((stop) => stop.code)).size, stops.length);
  assert.deepEqual(
    stops.filter((stop) => stop.name === 'Gendarmerie').map((stop) => [stop.code, stop.ids]),
    [
      ['gendarmerie', ['BNGENS']],
      ['gendarmerie-2', ['HYGENN', 'HYGENS']],
    ],
  );
  const twins = groupStops(
    [
      { id: '1', code: '', name: 'Château', lat: 0, lon: 0 },
      { id: '2', code: '', name: 'Chateau', lat: 0, lon: 0 },
    ],
    {},
  );
  assert.deepEqual(
    twins.map((stop) => stop.code),
    ['chateau'],
  );
});

test('a stop is typed by its name, a few of its words or a platform id', () => {
  const name = (typed) => findStop(stops, typed)?.name ?? null;
  assert.equal(name('liberte'), 'Liberté');
  assert.equal(name('LIBERTÉ'), 'Liberté');
  assert.equal(name('gare routiere'), 'Gare Routière (Toulon)');
  assert.equal(name('ponton toul'), 'Ponton Toulon');
  assert.equal(name('TOLIBN'), 'Liberté');
  assert.equal(name('tolibs'), 'Liberté');
  assert.equal(findStop(stops, 'gendarmerie-2').ids.join(), 'HYGENN,HYGENS');
  // Two places named "St Martin", several pontoons: the user says which.
  assert.equal(name('st martin'), null);
  assert.equal(name('ponton'), null);
  assert.equal(name('Nulle part'), null);
  assert.equal(name(''), null);
  assert.deepEqual(
    searchStops(stops, 'ponton').map((stop) => stop.name),
    [
      'Ponton Espace Marine',
      'Ponton Président',
      'Ponton Sablettes',
      'Ponton Seyne',
      'Ponton St Mandrier',
      'Ponton Tamaris',
      'Ponton Toulon',
    ],
  );
  assert.deepEqual(searchStops(stops, '  '), []);
});

/**
 * @description A network on the fake Mistral, with its store.
 * @param {object} [options] - `{ path, clock }`.
 * @returns {Promise<object>} `{ network, api, fetch, store, clock, path }`.
 */
async function network({ path = storePath(), clock = { now: NOW } } = {}) {
  const fetch = fakeMistral();
  const api = createMistralClient({
    fetch,
    now: () => clock.now,
    gtfsUrl: GTFS_URL,
    tripUpdatesUrl: TRIP_UPDATES_URL,
    alertsUrl: ALERTS_URL,
  });
  const store = createStore({ path });
  await store.load();
  return {
    network: createNetwork({
      api,
      store,
      zipPath: join(dirname(path), 'mistral-toulon-gtfs.zip'),
      now: () => clock.now,
      isNewDay: (since) => newDaySince(since, clock.now, TZ),
      timeZone: TZ,
      logger: silent,
    }),
    api,
    fetch,
    store,
    clock,
    path,
  };
}

test('the timetable is read once, kept with the zip, asked again daily (304)', async () => {
  const first = await network();
  assert.equal((await first.network.lines()).length, 29);
  assert.equal((await first.network.stops()).length, 548);
  await first.network.resolveStop('liberte');
  assert.equal(first.fetch.calls.length, 1);
  assert.equal(first.store.data.network.lastModified, LAST_MODIFIED);
  assert.ok(existsSync(join(dirname(first.path), 'mistral-toulon-gtfs.zip')));
  // A restart: the store and the zip, nothing downloaded.
  const restart = await network({ path: first.path });
  assert.equal((await restart.network.resolveLine('bateau 28')).id, '28M');
  assert.equal(restart.fetch.calls.length, 0);
  // The next day: asked again with If-Modified-Since, unchanged.
  restart.clock.now = NOW + 24 * 3600 * 1000;
  await restart.network.lines();
  assert.deepEqual(restart.fetch.calls, [{ path: GTFS_URL, since: LAST_MODIFIED }]);
  assert.equal(restart.api.requests.notModified, 1);
  // A failure keeps what is known.
  restart.fetch.state.fail = 503;
  assert.equal((await restart.network.lines(true)).length, 29);
});

test('without anything kept, a failure is an error', async () => {
  const { network: net, fetch } = await network();
  fetch.state.fail = 'network';
  await assert.rejects(net.lines(), { kind: 'unreachable' });
});

test('the timetable of the stops: built from the zip, kept while it holds them', async () => {
  const { network: net } = await network();
  const liberte = await net.resolveStop('liberte');
  const pontoon = await net.resolveStop('ponton toulon');
  const first = await net.timetable([liberte]);
  assert.deepEqual(first.codes, ['liberte']);
  assert.equal(first.from, '20261201');
  assert.equal(first.to, '20261208');
  assert.ok(first.rows.length > 50);
  assert.ok(first.rows.every(([, stopId]) => liberte.ids.includes(stopId)));
  // Kept as is for the same stop.
  assert.equal(await net.timetable([liberte]), first);
  // Another stop: both.
  const both = await net.timetable([pontoon]);
  assert.deepEqual(both.codes, ['liberte', 'ponton-toulon']);
  assert.equal(net.describeTimetable().stops.length, 2);
  assert.deepEqual(net.linesOfPlatform('TOPTOS'), ['8M', '18M', '28M']);
  assert.equal(net.peekLine('0001').name, '1');
  assert.equal(net.peekLine('T').mode, 'cable');
});
