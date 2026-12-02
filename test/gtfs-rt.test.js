import { test } from 'node:test';
import assert from 'node:assert/strict';

import { decodeFeed, readVarint } from '../src/gtfs-rt.js';
import { TRIP_UPDATES, ALERTS, NOW, encodeFeed, varint } from './helpers/fixtures.js';

test('varints, negative ones on 64 bits', () => {
  assert.deepEqual(readVarint(varint(300), 0), [300n, 2]);
  assert.equal(BigInt.asIntN(64, readVarint(varint(-44), 0)[0]), -44n);
  assert.throws(() => readVarint(Buffer.from([0x80]), 0), { kind: 'invalid' });
});

test('the real trip updates of Mistral', () => {
  const feed = decodeFeed(TRIP_UPDATES);
  // Read two minutes before the alerts of the fixture.
  assert.equal(feed.timestamp, 1796243955);
  assert.ok(NOW / 1000 - feed.timestamp < 300);
  assert.equal(feed.tripUpdates.length, 33);
  const [first] = feed.tripUpdates;
  assert.deepEqual([first.tripId, first.routeId], ['5799790', '0001']);
  assert.ok(first.stops.length > 0);
  // Early or late, in seconds; no stop_sequence anywhere.
  const delays = feed.tripUpdates.flatMap((update) =>
    update.stops.map((stop) => stop.departure?.delay ?? stop.arrival?.delay ?? 0),
  );
  assert.ok(delays.some((delay) => delay < 0));
  assert.ok(delays.some((delay) => delay > 0));
  assert.ok(feed.tripUpdates.every((update) => update.stops.every((s) => s.sequence === null)));
  // The works of the Pont de la Clue: the 39 skips Lianes, Amandiers, Fleurie.
  const line39 = feed.tripUpdates.find((update) => update.routeId === '0039');
  const skipped = line39.stops.filter((stop) => stop.skipped).map((stop) => stop.stopId);
  assert.deepEqual(skipped, ['GALIAS', 'GAAMAS', 'GAFLES', 'GAPOUS']);
  assert.ok(line39.stops.filter((stop) => stop.skipped).every((stop) => !stop.departure));
});

test('the real alerts of Mistral: lines, periods, effects, texts', () => {
  const { alerts } = decodeFeed(ALERTS);
  assert.equal(alerts.length, 12);
  const cableCar = alerts.find((alert) => alert.routeIds.includes('T'));
  assert.deepEqual(
    [cableCar.id, cableCar.effect, cableCar.periods],
    ['594690c4-1e63-4f18-b0c4-a58ad8473757', 2, [{ start: 1795680240, end: 1801953900 }]],
  );
  assert.match(cableCar.header, /^Jusqu'au 06\/02 : Fermeture annuelle du Téléphérique/);
  assert.match(cableCar.description, /indisponible/);
  const works = alerts.find((alert) => /Pont de la Clue/.test(alert.header));
  assert.deepEqual([works.routeIds, works.effect], [['0039', '0098'], 2]);
  const holidays = alerts.find((alert) => /Horaires Exceptionnels/.test(alert.header));
  assert.ok(holidays.routeIds.includes('8M'));
  assert.match(holidays.url, /^https:\/\/www\.reseaumistral\.com\/deviation\//);
});

test('cancelled trips, skipped stops, effects; garbage refused', () => {
  const feed = decodeFeed(
    encodeFeed({
      tripUpdates: [
        { tripId: '1', routeId: '0001', cancelled: true },
        {
          tripId: '2',
          routeId: '0002',
          directionId: 1,
          stops: [
            { stopId: 'TOLIBN', time: 1796244300, delay: -30 },
            { stopId: 'TOLIBS', skipped: true },
          ],
        },
      ],
      alerts: [{ id: 'a', routeIds: ['8M'], stopIds: ['TOPTOS'], effect: 1, url: 'https://x.fr' }],
    }),
  );
  assert.equal(feed.tripUpdates[0].cancelled, true);
  const [arrival, skipped] = feed.tripUpdates[1].stops;
  assert.deepEqual(arrival.departure, { delay: -30, time: 1796244300 });
  assert.equal(skipped.skipped, true);
  assert.equal(feed.tripUpdates[1].directionId, 1);
  assert.deepEqual(
    [feed.alerts[0].effect, feed.alerts[0].stopIds, feed.alerts[0].url],
    [1, ['TOPTOS'], 'https://x.fr'],
  );
  assert.throws(() => decodeFeed(Buffer.from('<html>Bad Gateway</html>')), { kind: 'invalid' });
  assert.throws(() => decodeFeed(Buffer.alloc(0)), { kind: 'invalid' });
});
