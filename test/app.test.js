// The whole integration against the fake Gladys of the SDK
// (`@gladysassistant/integration-sdk/testing`), which checks the discovered
// devices, the states and the scene events like the host API does, and a
// fake Réseau Mistral serving real (reduced) open data.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';

import { createApp, SCENE_ACTIONS, ACTIONS, IDLE_INTERVAL_MS } from '../src/app.js';
import { WIDGETS } from '../src/widgets.js';
import { TRIGGERS } from '../src/events.js';
import { formatTime } from '../src/time.js';
import {
  fakeMistral,
  storePath,
  silent,
  encodeFeed,
  alert1,
  NOW,
  TZ,
  GTFS_URL,
  TRIP_UPDATES_URL,
  ALERTS_URL,
} from './helpers/fixtures.js';

const CONFIG = {
  stop_1: 'Liberté',
  stop_1_line: 'ligne 1',
  stop_1_direction: 'Beaucaire',
  stop_2: 'gare routiere toulon',
  stop_3: 'Nulle part',
  lines: '1, bateau 8, téléphérique, Z9',
  interval: '60',
  language: 'fr',
};
const URLS = { gtfsUrl: GTFS_URL, tripUpdatesUrl: TRIP_UPDATES_URL, alertsUrl: ALERTS_URL };
const PREFIX = 'ext:test-integration';
const LIBERTE_1 = `${PREFIX}:stop:liberte_1_beaucaire`;
const LIBERTE_2 = `${PREFIX}:stop:liberte_2`;
const GARE = `${PREFIX}:stop:gare-routiere-toulon`;
const L1 = `${PREFIX}:line:1`;
const BOAT_8M = `${PREFIX}:line:8m`;
const CABLE_CAR = `${PREFIX}:line:t`;
const MINUTE = 60 * 1000;
const TRIP_UPDATES = 'trip_updates';

/**
 * @description The integration, connected to a fake Gladys and a fake Mistral.
 * @param {object} [options] - `{ config, path, logger }`.
 * @returns {Promise<object>} `{ gladys, app, api, clock, path }`.
 */
async function startApp({ config = CONFIG, path = storePath(), logger = silent } = {}) {
  const clock = { now: NOW };
  const api = fakeMistral();
  const gladys = createFakeGladys({ config });
  const app = createApp(gladys, {
    fetch: api,
    ...URLS,
    storePath: path,
    now: () => clock.now,
    timeZone: TZ,
    timers: false,
    logger,
  });
  await gladys.connect();
  await app.whenReady();
  return { gladys, app, api, clock, path };
}

const created = async (gladys, externalId) => {
  const device = gladys.fake.discoveredDevices.find((d) => d.external_id === externalId);
  assert.ok(device, `${externalId} is offered`);
  await gladys.fake.deviceCreated(device);
  return device;
};
const eventsOf = (gladys, key) => gladys.fake.sceneEvents.filter((event) => event.key === key);
const realtimeReads = (app) => app.api.requests.byEndpoint[TRIP_UPDATES] ?? 0;
const tripOf = (passage) => passage.trip.split('@')[0];

test('two stops and three lines become five devices; unknown names are reported', async (t) => {
  const { gladys, api } = await startApp();
  t.after(() => gladys.fake.shutdown());
  assert.deepEqual(
    gladys.fake.discoveredDevices.map((device) => [device.external_id, device.name]),
    [
      [LIBERTE_1, 'Mistral Liberté (1 → Beaucaire)'],
      [GARE, 'Mistral Gare Routière (Toulon)'],
      [L1, 'Mistral ligne 1'],
      [BOAT_8M, 'Mistral bateau-bus 8M'],
      [CABLE_CAR, 'Mistral téléphérique'],
    ],
  );
  const status = gladys.fake.connectionStatus;
  assert.equal(status.connected, true);
  assert.equal(
    status.message.fr,
    'Connecté au réseau Mistral : 2 arrêt(s), 3 ligne(s), temps réel lu toutes les 60 s. Inconnu ou ambigu : Nulle part, Z9.',
  );
  // The timetable once, the real time of both stops in one request, the alerts.
  assert.deepEqual(
    api.calls.map((call) => call.path),
    [GTFS_URL, TRIP_UPDATES_URL, ALERTS_URL],
  );
  // The first readings are a baseline: nothing fires.
  assert.deepEqual(gladys.fake.sceneEvents, []);
});

test('created devices get their states, sent again after the creation', async (t) => {
  const { gladys, app, api, clock } = await startApp();
  t.after(() => gladys.fake.shutdown());
  await created(gladys, LIBERTE_1);
  await created(gladys, GARE);
  await created(gladys, CABLE_CAR);
  const [next] = app.getSnapshot('liberte_1_beaucaire').passages;
  assert.equal(next.destination, 'Beaucaire');
  assert.equal(gladys.fake.lastState(`${LIBERTE_1}:wait`), Math.floor((next.at - NOW) / MINUTE));
  assert.equal(
    gladys.fake.lastState(`${LIBERTE_1}:next`),
    '1 → Beaucaire · 3 min (+2 min de retard)',
  );
  assert.equal(
    gladys.fake.lastState(`${GARE}:next`),
    '39 → Lycée Golf Hôtel · À l’approche (+1 min de retard)',
  );
  // The cable car, closed for the winter.
  assert.equal(
    gladys.fake.lastState(`${CABLE_CAR}:status`),
    "Trafic très perturbé : Jusqu'au 06/02 : Fermeture annuelle du Téléphérique",
  );
  assert.equal(gladys.fake.lastState(`${CABLE_CAR}:messages`), 1);
  // The bus gets four minutes late; the line not created gets nothing.
  api.state.tripUpdates = encodeFeed({
    timestamp: (NOW + MINUTE) / 1000,
    tripUpdates: [
      {
        tripId: tripOf(next),
        routeId: '0001',
        stops: [{ stopId: next.platform, time: (next.scheduled + 4 * MINUTE) / 1000, delay: 240 }],
      },
    ],
  });
  clock.now += MINUTE;
  await app.readStops();
  assert.equal(gladys.fake.lastState(`${LIBERTE_1}:delay`), 4);
  assert.match(gladys.fake.lastState(`${LIBERTE_1}:next`), /\(\+4 min de retard\)$/);
  assert.equal(gladys.fake.lastState(`${L1}:status`), undefined);
});

test('departure soon: fired close to its mark, once, between two readings too', async (t) => {
  const { gladys, app, api, clock } = await startApp({
    config: {
      stop_1: 'Liberté',
      stop_1_line: '2',
      stop_1_direction: 'La Seyne',
      language: 'en',
    },
  });
  t.after(() => gladys.fake.shutdown());
  const passage = app
    .getSnapshot('liberte_2_la-seyne')
    .passages.find((entry) => entry.scheduled > NOW + 20 * MINUTE);
  clock.now += MINUTE;
  const at = clock.now + 12 * MINUTE;
  api.state.tripUpdates = encodeFeed({
    timestamp: clock.now / 1000,
    tripUpdates: [
      {
        tripId: tripOf(passage),
        routeId: '0002',
        stops: [
          { stopId: passage.platform, time: at / 1000, delay: (at - passage.scheduled) / 1000 },
        ],
      },
    ],
  });
  await app.readStops({ force: true });
  const ours = () =>
    eventsOf(gladys, TRIGGERS.DEPARTURE_SOON).filter(
      (event) => event.data.time === formatTime(at, TZ),
    );
  assert.deepEqual(ours(), []);
  // Seven minutes later, without a reading: the 5-minute mark (between readings).
  clock.now += 7 * MINUTE + 10000;
  await app.checkReminders();
  assert.deepEqual(
    ours().map((event) => [event.data.minutes, event.data.line, event.data.destination]),
    [['5', '2', 'La Seyne']],
  );
  assert.equal(ours()[0].data.stop, `${PREFIX}:stop:liberte_2_la-seyne`);
  assert.match(
    ours()[0].data.summary,
    new RegExp(`^2 towards La Seyne leaves Liberté in 5 min \\(${formatTime(at, TZ)}`),
  );
  await app.checkReminders();
  await app.readStops({ force: true });
  assert.equal(ours().length, 1);
});

test('departure cancelled: fired once per trip of the next hour', async (t) => {
  const { gladys, app, api } = await startApp({
    config: { stop_1: 'Liberté', stop_1_line: '2', language: 'fr' },
  });
  t.after(() => gladys.fake.shutdown());
  const passage = app
    .getSnapshot('liberte_2')
    .passages.find(
      (entry) => entry.destination === 'La Seyne' && entry.scheduled > NOW + 10 * MINUTE,
    );
  api.state.tripUpdates = encodeFeed({
    tripUpdates: [{ tripId: tripOf(passage), routeId: '0002', cancelled: true }],
  });
  await app.readStops({ force: true });
  await app.readStops({ force: true });
  const time = formatTime(passage.scheduled, TZ);
  const cancelled = eventsOf(gladys, TRIGGERS.DEPARTURE_CANCELLED);
  assert.deepEqual(
    cancelled.map((event) => [event.data.line, event.data.time, event.data.stop]),
    [['2', time, LIBERTE_2]],
  );
  assert.equal(
    cancelled[0].data.summary,
    `Le 2 de ${time} vers ${passage.destination} à Liberté est supprimé.`,
  );
  // Shown in the widget, left out of the waits (a row long enough to hold it:
  // "2 → Valgora (La Valette)" would cut it).
  const widget = await gladys.fake.widgetGet(WIDGETS.DEPARTURES, { settings: {}, language: 'fr' });
  assert.ok(
    widget.data.content.components[2].items.some((item) => item.value.includes(`supprimé ${time}`)),
  );
});

test('the stops skipped tonight by the works of the 39 are cancelled passages', async (t) => {
  const { gladys, app } = await startApp({ config: { stop_1: 'Lianes', language: 'fr' } });
  t.after(() => gladys.fake.shutdown());
  const [skipped] = app.getSnapshot('lianes').passages;
  assert.deepEqual(
    [skipped.line, skipped.destination, skipped.cancelled],
    ['39', 'Lycée Golf Hôtel', true],
  );
  // The first reading is a baseline: nothing fires for it.
  assert.deepEqual(eventsOf(gladys, TRIGGERS.DEPARTURE_CANCELLED), []);
});

test('a disruption, then back to normal: fired once each, never again after a restart', async (t) => {
  const path = storePath();
  const config = { stop_1: 'Liberté', lines: '1', language: 'fr' };
  const { gladys, app, api, clock } = await startApp({ config, path });
  t.after(() => gladys.fake.shutdown());
  // Line 1 diverted.
  api.state.alerts = encodeFeed({ alerts: [alert1()] });
  await app.trafficTick();
  assert.deepEqual(
    gladys.fake.sceneEvents.map((event) => [event.key, event.data.line_name, event.data.kind]),
    [
      [TRIGGERS.LINE_DISRUPTED, 'Ligne 1', undefined],
      [TRIGGERS.TRAFFIC_MESSAGE, 'Ligne 1', 'disrupted'],
    ],
  );
  const [disrupted] = gladys.fake.sceneEvents;
  assert.equal(disrupted.data.line, L1);
  assert.deepEqual(
    [disrupted.data.state, disrupted.data.title, disrupted.data.start],
    ['disrupted', 'Ce soir : Travaux bd de Strasbourg - L.1', '02/12 20:41'],
  );
  assert.equal(
    disrupted.data.summary,
    'Ligne 1 : Trafic perturbé (Ce soir : Travaux bd de Strasbourg - L.1)',
  );
  // The same reading again: nothing new.
  await app.trafficTick();
  assert.equal(gladys.fake.sceneEvents.length, 2);
  // A restart on the same /data: nothing replayed, nothing downloaded again.
  const second = createFakeGladys({ config });
  t.after(() => second.fake.shutdown());
  const calls = api.calls.length;
  const restarted = createApp(second, {
    fetch: api,
    ...URLS,
    storePath: path,
    now: () => clock.now,
    timeZone: TZ,
    timers: false,
    logger: silent,
  });
  await second.connect();
  await restarted.whenReady();
  assert.deepEqual(second.fake.sceneEvents, []);
  assert.ok(!api.calls.slice(calls).some((call) => call.path === GTFS_URL));
  // The detour over; a mere information still runs.
  clock.now += 30 * MINUTE;
  api.state.alerts = encodeFeed({ alerts: [alert1({ effect: 6 })] });
  await restarted.trafficTick();
  assert.deepEqual(
    second.fake.sceneEvents.map((event) => [event.key, event.data.state]),
    [[TRIGGERS.LINE_RESTORED, 'info']],
  );
});

test('one request for every stop; quiet stops every 10 minutes', async (t) => {
  const { gladys, app, clock } = await startApp({
    config: {
      stop_1: 'Liberté',
      stop_2: 'Liberté',
      stop_2_line: '1',
      interval: '30',
      added_stops: [
        { stop: 'mourillon', line: '', direction: '' },
        { stop: 'gare-routiere-toulon', line: '0039', direction: '' },
      ],
    },
  });
  t.after(() => gladys.fake.shutdown());
  assert.equal(app.getStops().length, 4);
  const before = realtimeReads(app);
  clock.now += 31 * 1000;
  await app.readStops();
  assert.equal(realtimeReads(app), before + 1, 'four devices, one request');
  // The pontoon of La Seyne sleeps until the first boat: read every 10 minutes.
  const night = await startApp({ config: { stop_1: 'Ponton Seyne' } });
  t.after(() => night.gladys.fake.shutdown());
  const quiet = realtimeReads(night.app);
  night.clock.now += 2 * MINUTE;
  await night.app.readStops();
  assert.equal(realtimeReads(night.app), quiet);
  night.clock.now += IDLE_INTERVAL_MS;
  await night.app.readStops();
  assert.equal(realtimeReads(night.app), quiet + 1);
});

test('the open data down: a clear status; without real time, the timetable', async (t) => {
  const { gladys, app, api, clock } = await startApp();
  t.after(() => gladys.fake.shutdown());
  await created(gladys, LIBERTE_1);
  api.state.fail = 503;
  await app.trafficTick();
  clock.now += 2 * MINUTE;
  await app.readStops();
  assert.equal(gladys.fake.connectionStatus.connected, false);
  assert.match(gladys.fake.connectionStatus.message.en, /do not answer \(alerts: HTTP 503\)/);
  // The timetable kept in /data still gives the departures.
  assert.match(gladys.fake.lastState(`${LIBERTE_1}:next`), /\(théorique\)$/);
  api.state.fail = null;
  await app.trafficTick();
  await app.readStops();
  assert.equal(gladys.fake.connectionStatus.connected, true);
  assert.doesNotMatch(gladys.fake.lastState(`${LIBERTE_1}:next`), /théorique/);
  // The real time alone failing: still connected, the timetable meanwhile.
  api.state.failRealtime = 502;
  clock.now += 2 * MINUTE;
  await app.readStops();
  assert.equal(gladys.fake.connectionStatus.connected, true);
  assert.match(gladys.fake.lastState(`${LIBERTE_1}:next`), /\(théorique\)$/);
});

test('widgets: followed stops, a typed stop, lines; valid in every language', async (t) => {
  const { gladys } = await startApp();
  t.after(() => gladys.fake.shutdown());
  for (const language of ['en', 'fr', 'de', 'es']) {
    const answers = [
      await gladys.fake.widgetGet(WIDGETS.DEPARTURES, { settings: {}, language }),
      await gladys.fake.widgetGet(WIDGETS.DEPARTURES, {
        settings: { stops: [LIBERTE_1, GARE] },
        language,
      }),
      await gladys.fake.widgetGet(WIDGETS.DEPARTURES, {
        settings: { stop_name: 'Ponton Toulon', line: 'bateau 28' },
        language,
      }),
      await gladys.fake.widgetGet(WIDGETS.TRAFFIC, { settings: {}, language }),
      await gladys.fake.widgetGet(WIDGETS.TRAFFIC, { settings: { lines: '8M' }, language }),
    ];
    for (const answer of answers) {
      assert.equal(answer.success, true);
      assert.deepEqual(validateWidgetContent(answer.data.content), [], language);
    }
  }
  const typed = await gladys.fake.widgetGet(WIDGETS.DEPARTURES, {
    settings: { stop_name: 'Ponton Toulon', line: 'bateau 28' },
    language: 'fr',
  });
  const [heading, , status] = typed.data.content.components;
  assert.equal(heading.text, 'Ponton Toulon (28M)');
  assert.deepEqual(
    status.items.map((item) => [item.label, item.value]),
    [
      ['28M → St Mandrier via PEM', '22:50'],
      ['28M → St Mandrier', 'demain 06:00'],
    ],
  );
  const traffic = await gladys.fake.widgetGet(WIDGETS.TRAFFIC, { settings: {}, language: 'fr' });
  assert.deepEqual(
    traffic.data.content.components[1].items.map((item) => [item.label, item.value]),
    [
      ['Ligne 1', 'Trafic normal'],
      ['Bateau-bus 8M', 'Trafic normal'],
      ['Téléphérique', 'Trafic très perturbé'],
    ],
  );
  const unknown = await gladys.fake.widgetGet(WIDGETS.TRAFFIC, {
    settings: { lines: 'Z9' },
    language: 'en',
  });
  assert.equal(unknown.data.content.components[0].text, 'Unknown or ambiguous: Z9.');
});

test('the traffic widget shows the boat-buses when no line is followed', async (t) => {
  const { gladys } = await startApp({ config: { stop_1: 'Liberté' } });
  t.after(() => gladys.fake.shutdown());
  const traffic = await gladys.fake.widgetGet(WIDGETS.TRAFFIC, { settings: {}, language: 'fr' });
  assert.deepEqual(
    traffic.data.content.components[1].items.map((item) => [item.label, item.value]),
    [
      ['Bateau-bus 8M', 'Trafic normal'],
      ['Bateau-bus 18M', 'Trafic normal'],
      ['Bateau-bus 28M', 'Trafic normal'],
    ],
  );
});

test('scene actions: next departures of a stop, traffic of a line', async (t) => {
  const { gladys, api } = await startApp();
  t.after(() => gladys.fake.shutdown());
  const next = await gladys.fake.sceneAction(SCENE_ACTIONS.GET_NEXT_DEPARTURES, { stop: GARE });
  assert.equal(next.success, true);
  const { outputs } = next.data;
  assert.deepEqual(
    [outputs.found, outputs.line, outputs.destination, outputs.minutes, outputs.realtime],
    [true, '39', 'Lycée Golf Hôtel', 0, true],
  );
  assert.equal(outputs.delay_minutes, 1);
  assert.equal(
    outputs.summary,
    'Prochain passage à Gare Routière (Toulon) : 39 vers Lycée Golf Hôtel à l’approche. Le suivant à 05:00.',
  );
  const cableCar = await gladys.fake.sceneAction(SCENE_ACTIONS.GET_LINE_TRAFFIC, {
    line: CABLE_CAR,
  });
  assert.deepEqual(
    [cableCar.data.outputs.line_name, cableCar.data.outputs.state, cableCar.data.outputs.disrupted],
    ['Téléphérique', 'major', true],
  );
  api.state.alerts = encodeFeed({ alerts: [alert1()] });
  const traffic = await gladys.fake.sceneAction(SCENE_ACTIONS.GET_LINE_TRAFFIC, { line: L1 });
  // A reading of less than 90 s is reused: the alert is not seen yet.
  assert.equal(traffic.data.outputs.state, 'normal');
  const first = await gladys.fake.sceneAction(SCENE_ACTIONS.GET_LINE_TRAFFIC, {});
  assert.deepEqual(
    [first.data.outputs.line_name, first.data.outputs.summary],
    ['Ligne 1', 'Ligne 1 : Trafic normal.'],
  );
});

test('configuration actions: test, find a stop, diagnostic', async (t) => {
  const { gladys, api } = await startApp();
  t.after(() => gladys.fake.shutdown());
  api.state.alerts = encodeFeed({ alerts: [alert1()] });
  const tested = await gladys.fake.action(ACTIONS.TEST_CONNECTION);
  assert.equal(tested.success, true);
  const fr = tested.data.message.fr;
  assert.match(fr, /^Open data Mistral joint : 29 lignes, 548 arrêts/);
  assert.match(fr, /Liberté \(1 → Beaucaire\) : \d+ passage\(s\), prochain 1 dans 3 min/);
  assert.match(fr, /Gare Routière \(Toulon\) : 7 passage\(s\), prochain 39 à l’approche/);
  assert.match(
    fr,
    /Ligne 1 : Trafic perturbé · Bateau-bus 8M : Trafic normal · Téléphérique : Trafic normal/,
  );
  assert.match(fr, /inconnu ou ambigu : Nulle part · inconnu ou ambigu : Z9/);
  // The timetable asked again, unchanged.
  assert.notEqual(api.calls.filter((call) => call.path === GTFS_URL).at(-1).since, '');
  const found = await gladys.fake.action(ACTIONS.SEARCH_STOP, { query: 'ponton' });
  const text = found.data.message.fr;
  assert.match(text, /^Saisissez le nom/);
  assert.match(text, /\n• Ponton Seyne \[SEPSES\] → 8M\n/);
  assert.match(text, /\n• Ponton Toulon \[TOPTOS\] → 8M, 18M, 28M$/);
  const short = await gladys.fake.action(ACTIONS.SEARCH_STOP, { query: 'r' });
  assert.match(short.data.message.en, /at least two letters/);
  const none = await gladys.fake.action(ACTIONS.SEARCH_STOP, { query: 'zzz' });
  assert.equal(none.data.message.en, 'No stop matches "zzz".');
  const diagnostic = await gladys.fake.action(ACTIONS.DIAGNOSTIC);
  assert.match(diagnostic.data.message.en, /Mistral diagnostic/);
});

test('add, list and remove stops with the buttons, beyond the three of the form', async (t) => {
  const { gladys, app } = await startApp();
  t.after(() => gladys.fake.shutdown());
  const added = await gladys.fake.action(ACTIONS.ADD_STOP, { stop: 'mourillon', line: 'ligne 23' });
  assert.match(added.data.message.en, /^Stop added: Mourillon \(23\)\. 3 stop\(s\)/);
  assert.deepEqual(gladys.fake.config.added_stops, [
    { stop: 'mourillon', line: '0023', direction: '' },
  ]);
  assert.ok(
    gladys.fake.discoveredDevices.some(
      (device) => device.external_id === `${PREFIX}:stop:mourillon_23`,
    ),
  );
  const snapshot = app.getSnapshot('mourillon_23');
  assert.ok(snapshot.passages.length > 0);
  assert.ok(snapshot.passages.every((p) => p.lineId === '0023'));
  const again = await gladys.fake.action(ACTIONS.ADD_STOP, { stop: 'Mourillon', line: '23' });
  assert.match(again.data.message.en, /already followed/);
  const unknown = await gladys.fake.action(ACTIONS.ADD_STOP, { stop: 'Nowhere' });
  assert.equal(unknown.data.message.en, 'Unknown or ambiguous: Nowhere.');
  const list = await gladys.fake.action(ACTIONS.LIST_STOPS);
  assert.equal(
    list.data.message.fr,
    '4 arrêt(s) suivi(s) :\n' +
      '1. Liberté (1 → Beaucaire) (formulaire, arrêt 1)\n' +
      '2. Gare Routière (Toulon) (formulaire, arrêt 2)\n' +
      '3. Nulle part (formulaire, arrêt 3, inconnu ou ambigu)\n' +
      '4. Mourillon (23)',
  );
  const inForm = await gladys.fake.action(ACTIONS.REMOVE_STOP, { stop: '2' });
  assert.match(inForm.data.message.en, /is stop 2 of the form/);
  const removed = await gladys.fake.action(ACTIONS.REMOVE_STOP, { stop: '4' });
  assert.match(removed.data.message.en, /^Stop removed: Mourillon \(23\)/);
  assert.deepEqual(gladys.fake.config.added_stops, []);
  assert.equal(app.getStops().length, 2);
});
