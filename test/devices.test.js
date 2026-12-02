// The traps of the Gladys core that the fake Gladys does not catch
// (community feedback, thread 11005): a device is only polled with
// should_poll AND poll_frequency, every feature needs min / max / read_only /
// has_feedback, a wrong category / type pair shows no icon nor label, and a
// single invalid field rejects the whole discovery batch.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import {
  DEVICE_FEATURE_CATEGORIES,
  DEVICE_FEATURE_TYPES,
  DEVICE_FEATURE_UNITS,
} from '@gladysassistant/integration-sdk';

import {
  stopKey,
  followedName,
  idsOf,
  parseExternalId,
  buildStopDevice,
  buildStopStates,
  buildLineDevice,
  buildLineStates,
  lineStatusText,
  DEVICE_TYPES,
} from '../src/device.js';
import { parseTraffic, lineTraffic } from '../src/traffic.js';
import { LANGUAGES } from '../src/i18n.js';
import { fakeGladys, NOW, TZ, passage, rawAlert } from './helpers/fixtures.js';

const LIBERTE_1 = {
  stop: { code: 'liberte', name: 'Liberté' },
  line: { id: '0001', name: '1', mode: 'bus' },
  direction: 'Coupiane',
};
LIBERTE_1.key = stopKey(LIBERTE_1.stop, LIBERTE_1.line, LIBERTE_1.direction);
LIBERTE_1.name = followedName(LIBERTE_1);
const GARE = {
  stop: { code: 'gare-routiere-toulon', name: 'Gare Routière (Toulon)' },
  line: null,
  direction: '',
};
GARE.key = stopKey(GARE.stop, null, '');
GARE.name = followedName(GARE);
const L1 = { id: '0001', name: '1', mode: 'bus' };
const L11B = { id: '011B', name: '11B', mode: 'bus' };
const BOAT_8M = { id: '8M', name: '8M', mode: 'boat' };
const CABLE_CAR = { id: 'T', name: 'T', mode: 'cable' };
const PASSAGES = [
  passage({ time: '21:55', delay: 1 }),
  passage({ time: '22:10', delay: 0 }),
  passage({ time: '21:50', line: '2', destination: 'Valgora (La Valette)' }),
];
const forStop = (list) =>
  list.filter((entry) => entry.lineId === '0001').sort((a, b) => a.at - b.at);
const traffic = parseTraffic({
  alerts: [
    rawAlert(),
    rawAlert({
      id: 'info-8m',
      routeIds: ['8M'],
      header: 'Horaires de nuit',
      description: 'Ponton Toulon : embarquement au quai provisoire après 22h.',
    }),
  ],
});

const devices = (language) => [
  buildStopDevice(fakeGladys, LIBERTE_1, language),
  buildStopDevice(fakeGladys, GARE, language),
  buildLineDevice(fakeGladys, L1, language),
  buildLineDevice(fakeGladys, BOAT_8M, language),
  buildLineDevice(fakeGladys, CABLE_CAR, language),
  buildLineDevice(fakeGladys, L11B, language),
];

// Pairs with an icon and a label in the Gladys front (front/src/utils/consts.js).
const PAIRS = [
  [DEVICE_FEATURE_CATEGORIES.TEXT, DEVICE_FEATURE_TYPES.TEXT.TEXT, undefined],
  [
    DEVICE_FEATURE_CATEGORIES.DURATION,
    DEVICE_FEATURE_TYPES.DURATION.INTEGER,
    DEVICE_FEATURE_UNITS.MINUTES,
  ],
  [DEVICE_FEATURE_CATEGORIES.COUNTER_SENSOR, DEVICE_FEATURE_TYPES.SENSOR.INTEGER, undefined],
];

test('devices are never polled by Gladys: the integration has its own timer', () => {
  for (const device of devices('en')) {
    assert.equal(device.should_poll, false, device.external_id);
    assert.equal(device.poll_frequency, undefined);
  }
});

test('every feature carries min, max, read_only and has_feedback, in every language', () => {
  for (const language of LANGUAGES) {
    for (const device of devices(language)) {
      for (const feature of device.features) {
        for (const key of ['min', 'max']) {
          assert.equal(typeof feature[key], 'number', `${feature.external_id}.${key}`);
        }
        assert.ok(feature.min <= feature.max, feature.external_id);
        assert.equal(feature.read_only, true, feature.external_id);
        assert.equal(feature.has_feedback, false, feature.external_id);
        assert.ok(feature.name.length > 0 && feature.name.length <= 255);
      }
      const names = new Set(device.features.map((feature) => feature.name));
      assert.equal(names.size, device.features.length, 'every feature has its own name');
    }
  }
});

test('category / type / unit pairs known to the Gladys front, from the SDK constants', () => {
  for (const feature of devices('en').flatMap((device) => device.features)) {
    assert.ok(
      PAIRS.some(
        ([category, type, unit]) =>
          feature.category === category && feature.type === type && feature.unit === unit,
      ),
      `${feature.external_id}: ${feature.category}/${feature.type}/${feature.unit}`,
    );
  }
});

test('ids from the code of the stop, the line name and the direction; read back', () => {
  const [liberte, gare, l1, boat, cableCar, l11b] = devices('fr');
  assert.equal(liberte.external_id, 'ext:mistral-toulon:stop:liberte_1_coupiane');
  assert.equal(liberte.name, 'Mistral Liberté (1 → Coupiane)');
  assert.equal(gare.external_id, 'ext:mistral-toulon:stop:gare-routiere-toulon');
  assert.equal(gare.name, 'Mistral Gare Routière (Toulon)');
  // The line name ("1"), never the route id ("0001").
  assert.deepEqual([l1.external_id, l1.name], ['ext:mistral-toulon:line:1', 'Mistral ligne 1']);
  assert.deepEqual(
    [boat.external_id, boat.name],
    ['ext:mistral-toulon:line:8m', 'Mistral bateau-bus 8M'],
  );
  assert.deepEqual(
    [cableCar.external_id, cableCar.name],
    ['ext:mistral-toulon:line:t', 'Mistral téléphérique'],
  );
  assert.equal(l11b.external_id, 'ext:mistral-toulon:line:11b');
  assert.deepEqual(
    devices('de')
      .slice(3, 5)
      .map((device) => device.name),
    ['Mistral Bootsbus 8M', 'Mistral Seilbahn'],
  );
  assert.equal(devices('en')[4].name, 'Mistral cable car');
  assert.deepEqual(parseExternalId('ext:mistral-toulon:stop:gare-routiere-toulon:wait'), {
    type: 'stop',
    key: 'gare-routiere-toulon',
  });
  assert.deepEqual(parseExternalId('ext:mistral-toulon:line:8m'), { type: 'line', key: '8m' });
  assert.equal(parseExternalId('something'), null);
  // Other accents or case in the direction: the same device.
  assert.equal(stopKey(LIBERTE_1.stop, LIBERTE_1.line, 'COUPIANE'), LIBERTE_1.key);
  assert.deepEqual(
    liberte.params.map((param) => [param.name, param.value]),
    [
      ['MISTRAL_STOP', 'Liberté'],
      ['MISTRAL_LINE', '1'],
      ['MISTRAL_DIRECTION', 'Coupiane'],
    ],
  );
});

test('stop states: the next passage, the two waits and the delay', () => {
  const states = buildStopStates(fakeGladys, LIBERTE_1, forStop(PASSAGES), {
    language: 'fr',
    now: NOW,
    timeZone: TZ,
  });
  const byKey = Object.fromEntries(
    states.map((s) => [s.device_feature_external_id.split(':').pop(), s.state ?? s.text]),
  );
  // 21:41:15: the 1 of 21:55, 1 min late (21:56), then the one of 22:10.
  assert.equal(byKey.wait, 14);
  assert.equal(byKey.following, 28);
  assert.equal(byKey.delay, 1);
  assert.equal(byKey.next, '1 → Coupiane · 14 min (+1 min de retard)');
  // The timetable only: no delay published, the text says it.
  const scheduled = buildStopStates(
    fakeGladys,
    LIBERTE_1,
    [passage({ time: '21:47', realtime: false })],
    { language: 'en', now: NOW, timeZone: TZ },
  );
  assert.deepEqual(
    scheduled.map((s) => s.device_feature_external_id.split(':').pop()),
    ['next', 'wait'],
  );
  assert.equal(scheduled[0].text, '1 → Coupiane · 5 min (timetable)');
  // A first trip of the next service day says its day, like the widget.
  const morning = buildStopStates(
    fakeGladys,
    LIBERTE_1,
    [passage({ time: '28:50', realtime: false })],
    { language: 'fr', now: NOW, timeZone: TZ },
  );
  assert.equal(morning[0].text, '1 → Coupiane · demain 04:50 (théorique)');
  // Nothing announced: the waits are left untouched.
  const empty = buildStopStates(fakeGladys, GARE, [], { language: 'es', now: NOW });
  assert.deepEqual(
    empty.map((s) => s.text),
    ['Ningún paso anunciado'],
  );
});

test('line states: the state with the title of the heaviest message, the count', () => {
  assert.deepEqual(
    buildLineStates(fakeGladys, L1, lineTraffic(traffic, '0001', NOW), 'fr').map(
      (s) => s.text ?? s.state,
    ),
    ['Trafic perturbé : Ce soir : Travaux bd de Strasbourg - L.1', 1],
  );
  assert.deepEqual(
    buildLineStates(fakeGladys, L11B, lineTraffic(traffic, '011B', NOW), 'en').map(
      (s) => s.text ?? s.state,
    ),
    ['Normal traffic', 0],
  );
  const [status] = buildLineStates(fakeGladys, BOAT_8M, lineTraffic(traffic, '8M', NOW), 'de');
  assert.equal(status.text, 'Verkehrsinformation: Horaires de nuit');
  assert.equal(lineStatusText({ state: 'major', messages: [] }, 'es'), 'Tráfico muy alterado');
});

test('the discovery batch and the states pass the checks of the fake host API', async (t) => {
  const gladys = createFakeGladys({});
  t.after(() => gladys.fake.shutdown());
  await gladys.connect();
  for (const language of LANGUAGES) {
    await gladys.publishDiscoveredDevices([
      buildStopDevice(gladys, LIBERTE_1, language),
      buildLineDevice(gladys, L1, language),
    ]);
  }
  const [stop, line] = gladys.fake.discoveredDevices;
  await gladys.fake.deviceCreated(stop);
  await gladys.fake.deviceCreated(line);
  await gladys.publishStates(
    buildStopStates(gladys, LIBERTE_1, forStop(PASSAGES), { language: 'en', now: NOW }),
  );
  await gladys.publishStates(buildLineStates(gladys, L1, lineTraffic(traffic, '0001', NOW), 'en'));
  assert.equal(idsOf(gladys, DEVICE_TYPES.STOP, LIBERTE_1.key).device, stop.external_id);
  assert.equal(idsOf(gladys, DEVICE_TYPES.LINE, '1').device, line.external_id);
  assert.equal(gladys.fake.lastState(`${stop.external_id}:wait`), 14);
  assert.equal(gladys.fake.lastState(`${line.external_id}:messages`), 1);
});
