import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  zipEntries,
  readEntry,
  splitCsvLine,
  eachRow,
  gtfsSeconds,
  serviceDates,
  readGtfs,
} from '../src/gtfs.js';
import { GTFS_ZIP, makeZip, gtfsFiles } from './helpers/fixtures.js';

test('a zip, deflated or stored, read through its central directory', async () => {
  for (const store of [false, true]) {
    const zip = makeZip({ 'a.txt': 'héllo', 'dir/b.txt': 'b' }, { store });
    const entries = zipEntries(zip);
    assert.deepEqual([...entries.keys()], ['a.txt', 'b.txt']);
    assert.equal((await readEntry(zip, entries, 'a.txt')).toString('utf8'), 'héllo');
    assert.equal(await readEntry(zip, entries, 'none.txt'), null);
  }
  assert.throws(() => zipEntries(Buffer.from('not a zip at all, not at all')), {
    kind: 'invalid',
  });
});

test('CSV: quotes, CRLF, a byte order mark', () => {
  assert.deepEqual(splitCsvLine('a,"b, c",d'), ['a', 'b, c', 'd']);
  assert.deepEqual(splitCsvLine('"say ""hi""",x'), ['say "hi"', 'x']);
  const rows = [];
  eachRow(Buffer.from('﻿id,name\r\n1,"Gare, Toulon"\r\n\r\n2,Liberté\r\n'), (row, column) =>
    rows.push([row[column('id')], row[column('name')]]),
  );
  assert.deepEqual(rows, [
    ['1', 'Gare, Toulon'],
    ['2', 'Liberté'],
  ]);
  eachRow(null, () => assert.fail('no row'));
});

test('GTFS times beyond midnight; the dates of the services', () => {
  assert.equal(gtfsSeconds('06:43:00'), 6 * 3600 + 43 * 60);
  assert.equal(gtfsSeconds('25:10:30'), 25 * 3600 + 10 * 60 + 30);
  assert.equal(gtfsSeconds('soon'), null);
  const calendar = Buffer.from(
    'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\n' +
      'WEEK,1,1,1,1,1,0,0,20261001,20261231\n',
  );
  const dates = Buffer.from(
    'service_id,date,exception_type\nWEEK,20261028,2\nSUN,20261101,1\nOLD,20250101,1\n',
  );
  assert.deepEqual(Object.fromEntries(serviceDates(calendar, dates, '20261026', '20261102')), {
    WEEK: ['20261026', '20261027', '20261029', '20261030', '20261102'],
    SUN: ['20261101'],
  });
});

test('the GTFS of Mistral: reference data, then the departures of some platforms', async () => {
  const reference = await readGtfs(GTFS_ZIP);
  assert.equal(reference.routes.length, 29);
  assert.equal(reference.stops.length, 969);
  assert.equal(reference.timetable, null);
  // The pontoon of Toulon: the three boat-buses.
  assert.deepEqual(reference.linesByStop.TOPTOS, ['8M', '18M', '28M']);
  assert.deepEqual(
    reference.routes.filter((route) => route.type !== 3).map((route) => [route.id, route.type]),
    [
      ['8M', 4],
      ['18M', 4],
      ['28M', 4],
      ['T', 6],
    ],
  );
  const { timetable } = await readGtfs(GTFS_ZIP, {
    stopIds: new Set(['TOLIBN', 'TOPTOS']),
    from: '20261202',
    to: '20261203',
  });
  assert.equal(timetable.rows.length, 23);
  assert.equal(timetable.rows.filter((row) => row[1] === 'TOPTOS').length, 6);
  for (const [tripId, stopId, seconds] of timetable.rows) {
    assert.ok(['TOLIBN', 'TOPTOS'].includes(stopId));
    assert.ok(seconds > 0 && seconds < 30 * 3600);
    const trip = timetable.trips[tripId];
    assert.ok(timetable.services[trip[1]].length > 0, tripId);
  }
  // A terminus is an arrival, never a departure.
  const files = gtfsFiles();
  const last = files['stop_times.txt'].trim().split('\n').at(-1).split(',');
  const { timetable: end } = await readGtfs(GTFS_ZIP, {
    stopIds: new Set([last[3]]),
    from: '20261201',
    to: '20261208',
  });
  assert.ok(!end.rows.some(([tripId]) => tripId === last[0]));
});

test('headsigns: "Direction_Faron" loses its prefix, "Aller" / "Retour" take the last stop', async () => {
  // The cable car runs again in the spring (closed for the winter).
  const { timetable: cableCar } = await readGtfs(GTFS_ZIP, {
    stopIds: new Set(['TELB']),
    from: '20270401',
    to: '20270402',
  });
  assert.ok(cableCar.rows.length > 0);
  assert.deepEqual(
    new Set(Object.values(cableCar.trips).map((trip) => trip[2])),
    new Set(['Faron']),
  );
  // The school run RE01: "Aller" ends at La Salvatte, "Retour" at L'Oratoire.
  const reference = await readGtfs(GTFS_ZIP);
  const { timetable: school } = await readGtfs(GTFS_ZIP, {
    stopIds: new Set(reference.stops.map((stop) => stop.id)),
    from: '20261203',
    to: '20261203',
  });
  const runs = Object.values(school.trips)
    .filter((trip) => trip[0] === 'RE01')
    .map((trip) => trip[2])
    .sort();
  assert.deepEqual(runs, ['Oratoire', 'Salvatte']);
});

test('a GTFS without its files is refused', async () => {
  await assert.rejects(readGtfs(makeZip({ 'agency.txt': 'agency_id\n1\n' })), {
    kind: 'invalid',
  });
});
