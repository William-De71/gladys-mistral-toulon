import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  directionTerms,
  serviceStart,
  indexTripUpdates,
  applyRealtime,
  buildPassages,
  minutesLeft,
  upcomingPassages,
  cancelledPassages,
  routeOf,
} from '../src/departures.js';
import { decodeFeed } from '../src/gtfs-rt.js';
import { NOW, encodeFeed, paris, passage, fixturePassages } from './helpers/fixtures.js';

const MINUTE = 60 * 1000;
const index = (tripUpdates) => indexTripUpdates(decodeFeed(encodeFeed({ tripUpdates })));

test('GTFS times count from noon minus 12 hours, even when the clocks change', () => {
  assert.equal(serviceStart('20261202'), Date.parse('2026-12-01T23:00:00Z'));
  // 25 October 2026: back to winter time at 03:00. Noon minus 12 hours is
  // 01:00 summer time, not midnight.
  assert.equal(serviceStart('20261025'), Date.parse('2026-10-24T23:00:00Z'));
  assert.deepEqual(directionTerms('Coupiane | Ste Musse'), ['coupiane', 'ste musse']);
  assert.deepEqual(directionTerms(''), []);
});

test('real time: the estimate of the platform, the closest one on a loop line', () => {
  const scheduled = paris('22:50');
  const at = (minutes) => (scheduled + minutes * MINUTE) / 1000;
  const updates = index([
    {
      tripId: '1',
      stops: [
        { stopId: 'TOLIBN', time: at(-40), delay: 0 },
        { stopId: 'TOLIBS', time: at(-5), delay: 30 },
        { stopId: 'TOLIBN', time: at(3), delay: 120 },
      ],
    },
    { tripId: '2', cancelled: true },
    { tripId: '3', stops: [{ stopId: 'TOLIBN', skipped: true }] },
  ]);
  assert.deepEqual(applyRealtime(updates.get('1'), 'TOLIBN', scheduled, NOW), {
    at: scheduled + 3 * MINUTE,
    realtime: true,
    cancelled: false,
  });
  // No estimate for this platform: the delay of the platform before it.
  assert.deepEqual(applyRealtime(updates.get('1'), 'TOMOUN', scheduled, NOW), {
    at: scheduled + 30000,
    realtime: true,
    cancelled: false,
  });
  assert.equal(applyRealtime(updates.get('2'), 'TOLIBN', scheduled, NOW).cancelled, true);
  // A cancelled trip of today says nothing of tomorrow.
  assert.equal(
    applyRealtime(updates.get('2'), 'TOLIBN', scheduled + 24 * 60 * MINUTE, NOW).cancelled,
    false,
  );
  assert.equal(applyRealtime(updates.get('3'), 'TOLIBN', scheduled, NOW).cancelled, true);
  // No update, or one of another day: the timetable only.
  assert.deepEqual(applyRealtime(undefined, 'TOLIBN', scheduled, NOW), {
    at: scheduled,
    realtime: false,
    cancelled: false,
  });
  assert.equal(
    applyRealtime(updates.get('1'), 'TOLIBN', scheduled + 24 * 60 * MINUTE, NOW).realtime,
    false,
  );
});

test('the passages of a real stop: timetable, real time, filters', async () => {
  const liberte = await fixturePassages('Liberté');
  assert.equal(liberte.length, 39);
  assert.ok(liberte.every((p, i) => i === 0 || liberte[i - 1].at <= p.at));
  // The buses under way are followed: the 1 towards Beaucaire, 2 min late.
  const [first] = liberte;
  assert.deepEqual(
    [first.line, first.destination, first.realtime, first.delay, minutesLeft(first, NOW)],
    ['1', 'Beaucaire', true, 2, 3],
  );
  assert.ok(liberte.some((p) => p.realtime && p.delay < 0));
  assert.ok(liberte.every((p) => p.at > NOW - 30000 && p.at <= NOW + 24 * 60 * MINUTE));
  // The next three hours, eight per route at most.
  const routes = Map.groupBy(liberte, routeOf);
  assert.ok([...routes.values()].every((list) => list.length <= 8));
  const timetable = await fixturePassages('Liberté', { realtime: false });
  assert.ok(timetable.every((p) => !p.realtime && p.delay === 0));
  const line1 = await fixturePassages('Liberté', {
    lineId: '0001',
    direction: 'coupiane|ste musse',
  });
  assert.deepEqual(
    line1.map((p) => [p.line, p.destination, p.realtime, p.delay]),
    [
      ['1', 'Hôpital Ste Musse', true, -1],
      ['1', 'Coupiane', true, 0],
    ],
  );
  // The works of the Pont de la Clue: the 39 does not serve Lianes tonight.
  const lianes = await fixturePassages('Lianes');
  assert.deepEqual(
    lianes.map((p) => [p.line, p.destination, p.cancelled, p.realtime]),
    [
      ['39', 'Lycée Golf Hôtel', true, false],
      ['39', 'Gare Routière Toulon', false, false],
    ],
  );
  // The pontoon of Toulon: the last boat of the evening, followed, then the
  // first ones of the next morning.
  assert.deepEqual(
    (await fixturePassages('Ponton Toulon')).map((p) => [p.line, p.destination, p.realtime]),
    [
      ['28M', 'St Mandrier via PEM', true],
      ['8M', 'Esp. Marine-Seyne', false],
      ['18M', 'Sablettes-Tamaris', false],
      ['28M', 'St Mandrier', false],
    ],
  );
  // The 3 leaves Mourillon from two platforms 167 m apart: listed once.
  const mourillon = await fixturePassages('Mourillon');
  assert.deepEqual(
    mourillon.map((p) => [p.line, p.destination, p.platform]),
    [
      ['3', '4 Ch. des Routes', 'TOMOUN'],
      ['23', 'Espace 3000', 'TOMOUI'],
      ['23', 'Gare de Toulon', 'TOMOUN'],
    ],
  );
  assert.deepEqual(buildPassages({ timetable: null, stop: { ids: [] }, now: NOW }), []);
});

test('waits, the passages to come, the cancelled ones', () => {
  const list = [
    passage({ time: '21:37' }),
    passage({ time: '21:47', cancelled: true }),
    passage({ time: '21:52' }),
  ];
  assert.equal(minutesLeft(list[2], NOW), 10);
  assert.equal(minutesLeft(list[0], NOW), 0);
  assert.deepEqual(
    upcomingPassages(list, NOW).map((p) => p.trip),
    ['1-21:52'],
  );
  assert.deepEqual(
    cancelledPassages(list, NOW).map((p) => p.trip),
    ['1-21:47'],
  );
  assert.equal(routeOf(list[0]), '0001|coupiane');
});
