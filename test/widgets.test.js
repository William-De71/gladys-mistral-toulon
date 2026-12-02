// The widget contents pass the validator of the SDK (what the core would
// drop or truncate), in every language.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';

import {
  buildDeparturesWidget,
  buildTrafficWidget,
  messageContent,
  readCount,
  routeValue,
  shortDate,
  dateText,
  BOARD_COUNT,
} from '../src/widgets.js';
import { parseTraffic, lineTraffic } from '../src/traffic.js';
import { LANGUAGES } from '../src/i18n.js';
import { NOW, TZ, passage, rawAlert, fixturePassages } from './helpers/fixtures.js';

const LIBERTE = await fixturePassages('Liberté');
const PONTOON = await fixturePassages('Ponton Toulon');
const line = (id, name, mode = 'bus') => ({ id, name, mode });

/**
 * @description Assert that the core would keep the content whole.
 * @param {object} content - The content.
 * @param {string} label - For the message.
 */
function assertValid(content, label) {
  assert.deepEqual(validateWidgetContent(content), [], label);
}

test('departures widget: one compact row per route, soonest first, in every language', () => {
  for (const language of LANGUAGES) {
    const content = buildDeparturesWidget({
      title: 'Liberté',
      passages: LIBERTE,
      readAt: NOW,
      count: 6,
      language,
      now: NOW,
      timeZone: TZ,
    });
    assertValid(content, language);
    const [heading, caption, status] = content.components;
    assert.equal(heading.text, 'Liberté');
    assert.match(caption.text, /^Mistral · .*21:41/);
    assert.equal(status.items.length, 6);
  }
  const fr = buildDeparturesWidget({
    title: 'Liberté',
    passages: LIBERTE,
    readAt: NOW,
    count: 4,
    language: 'fr',
    now: NOW,
    timeZone: TZ,
  });
  assert.deepEqual(
    fr.components[2].items.map((item) => [item.label, item.value]),
    [
      ['1 → Beaucaire', '3 min · 21 min'],
      ['39 → Lycée Golf Hôtel', '4 min'],
      ['3 → 4 Ch. des Routes', '5 min · 35 min'],
      ['1 → Hôpital Ste Musse', '14 min'],
    ],
  );
});

test('departures widget: a cancelled trip and a late one colour their row', () => {
  const passages = [
    passage({ time: '21:45', cancelled: true, trip: 'C1' }),
    passage({ time: '21:53', trip: 'C2' }),
    passage({ time: '21:43', line: '3', destination: 'Mourillon', delay: 6 }),
    passage({ time: '21:47', line: '2', destination: 'La Seyne' }),
  ].sort((a, b) => a.at - b.at);
  const content = buildDeparturesWidget({
    title: 'Liberté',
    passages,
    readAt: NOW,
    count: 6,
    language: 'fr',
    now: NOW,
    timeZone: TZ,
  });
  assertValid(content, 'troubled');
  assert.deepEqual(
    content.components[2].items.map((item) => [item.label, item.value, item.color]),
    [
      ['2 → La Seyne', '5 min', 'success'],
      ['3 → Mourillon', '7 min', 'warning'],
      ['1 → Coupiane', 'supprimé 21:45 · 11 min', 'warning'],
    ],
  );
});

test('departures widget: the two next trips, the cancellations of the hour, the colour of what is shown', () => {
  const rows = (passages) =>
    buildDeparturesWidget({
      title: 'Liberté',
      passages: passages.sort((a, b) => a.at - b.at),
      readAt: NOW,
      count: 6,
      language: 'fr',
      now: NOW,
      timeZone: TZ,
    }).components[2].items.map((item) => [item.label, item.value, item.color]);
  // A cancellation after the two next trips is shown: it explains the orange.
  assert.deepEqual(
    rows([
      passage({ time: '21:47' }),
      passage({ time: '21:57' }),
      passage({ time: '22:07', cancelled: true }),
    ]),
    [['1 → Coupiane', '5 min · 15 min · supprimé 22:07', 'warning']],
  );
  // A cancellation between two trips does not hide the second one.
  assert.deepEqual(
    rows([
      passage({ time: '21:47' }),
      passage({ time: '21:57', cancelled: true }),
      passage({ time: '22:07' }),
    ]),
    [['1 → Coupiane', '5 min · supprimé 21:57 · 25 min', 'warning']],
  );
  // Beyond the hour, the same service day: still two trips.
  assert.deepEqual(rows([passage({ time: '23:55' }), passage({ time: '24:05' })]), [
    ['1 → Coupiane', '23:55 · 00:05', 'success'],
  ]);
  // Too long for one line: the trip after the next goes first, then the
  // latest cancellations; the next trip that runs always stays.
  const far = (fields) => passage({ destination: 'Hôpital Ste Musse', ...fields });
  assert.deepEqual(
    rows([
      far({ time: '21:44', cancelled: true }),
      far({ time: '21:45', cancelled: true }),
      far({ time: '21:48' }),
      far({ time: '22:02' }),
    ]),
    [['1 → Hôpital Ste Musse', 'supprimé 21:44 · 6 min', 'warning']],
  );
  // A row cut down to its next trip is no longer orange for what it hides.
  const longest = (fields) =>
    passage({
      destination: 'Ecoles L.Palazy - J.Ferry vers Estagnol - Ch.Long - Terrimas',
      ...fields,
    });
  assert.deepEqual(
    rows([longest({ time: '21:45', cancelled: true }), longest({ time: '21:48' })]).map(
      ([, value, color]) => [value, color],
    ),
    [['6 min', 'success']],
  );
});

test('departures widget: times beyond an hour, nothing announced', () => {
  const options = { language: 'en', now: NOW, timeZone: TZ };
  const late = [passage({ time: '21:47' }), passage({ time: '24:10', realtime: false })];
  assert.equal(routeValue(late, options), '5 min · 00:10');
  // A night passage of the same service day stays a plain time; the next
  // service day says its day, and only the next passage is shown then.
  assert.equal(routeValue([passage({ time: '24:30' })], options), '00:30');
  const timetable = (time) => passage({ time, realtime: false });
  const morning = buildDeparturesWidget({
    title: 'Ponton Seyne',
    passages: [timetable('28:50'), timetable('29:20')],
    readAt: NOW,
    count: 6,
    language: 'fr',
    now: NOW,
    timeZone: TZ,
  });
  assertValid(morning, 'tomorrow');
  assert.equal(morning.components[2].items[0].value, 'demain 04:50');
  assert.equal(routeValue([timetable('53:10')], options), 'Fri 05:10');
  const empty = buildDeparturesWidget({
    title: 'Ponton Seyne',
    passages: [],
    readAt: NOW,
    count: 6,
    language: 'de',
    now: NOW,
    timeZone: TZ,
  });
  assertValid(empty, 'empty');
  assert.equal(
    empty.components[1].text,
    'Keine Abfahrt angekündigt. Mistral · aktualisiert um 21:41.',
  );
  assert.equal(empty.ttl_seconds, 300);
});

test('departures widget: several stops in one list, a row per stop then its routes', () => {
  const content = buildDeparturesWidget({
    boards: [
      { title: 'Liberté', label: 'Liberté', passages: LIBERTE, readAt: NOW },
      { title: 'Ponton Toulon', label: 'Ponton Toulon', passages: PONTOON, readAt: NOW - 60000 },
      { title: 'Ponton Seyne', label: 'Ponton Seyne', passages: [], readAt: NOW },
    ],
    count: 6,
    language: 'fr',
    now: NOW,
    timeZone: TZ,
  });
  assertValid(content, 'several');
  const [heading, caption, status] = content.components;
  assert.equal(heading.text, 'Liberté · Ponton Toulon · Ponton Seyne');
  assert.equal(caption.text, 'Mistral');
  assert.equal(status.items[0].icon, 'map-pin');
  assert.equal(status.items[0].value, 'lu à 21:41');
  // The pontoon: the last boat of the evening, then the next morning.
  const pontoon = status.items.findIndex((item) => item.label === 'Ponton Toulon');
  assert.deepEqual(
    status.items.slice(pontoon, pontoon + 3).map((item) => [item.label, item.value]),
    [
      ['Ponton Toulon', 'lu à 21:40'],
      ['28M → St Mandrier via PEM', '22:50'],
      ['8M → Esp. Marine-Seyne', 'demain 06:00'],
    ],
  );
  assert.equal(status.items.at(-1).value, 'Aucun passage annoncé');
  assert.ok(status.items.length <= 10);
});

test('traffic widget: states, messages under way and coming, in every language', () => {
  const traffic = parseTraffic({
    alerts: [
      rawAlert(),
      rawAlert({
        id: 'info-8m',
        routeIds: ['8M'],
        header: 'Horaires de nuit',
        description: 'Ponton Toulon : embarquement au quai provisoire après 22h.',
        url: 'https://www.reseaumistral.com/deviation/info.pdf',
      }),
      rawAlert({
        id: 'clue',
        routeIds: ['0039'],
        header: 'TR/L39/Dev/ CODE',
        description:
          'Travaux Pont de la Clue : la ligne 39 est déviée. Arrêts non desservis : "Lianes" et "Fleurie".',
        periods: [{ start: NOW / 1000 + 2 * 86400, end: NOW / 1000 + 2 * 86400 + 5 * 3600 }],
      }),
      rawAlert({
        id: 'winter',
        routeIds: ['T'],
        effect: 2,
        header: "Jusqu'au 06/02 : Fermeture annuelle du Téléphérique",
        description: 'Le téléphérique est indisponible dans le cadre de sa fermeture annuelle.',
        periods: [{ start: 1795680240, end: 1801953900 }],
      }),
    ],
  });
  const lines = [
    line('0001', '1'),
    line('8M', '8M', 'boat'),
    line('0039', '39'),
    line('T', 'T', 'cable'),
    line('0002', '2'),
  ].map((entry) => ({ line: entry, traffic: lineTraffic(traffic, entry.id, NOW) }));
  for (const language of LANGUAGES) {
    const content = buildTrafficWidget({ lines, readAt: NOW, language, now: NOW, timeZone: TZ });
    assertValid(content, language);
  }
  const fr = buildTrafficWidget({ lines, readAt: NOW, language: 'fr', now: NOW, timeZone: TZ });
  const [heading, status, cards, caption] = fr.components;
  assert.equal(heading.text, 'Trafic Mistral');
  assert.deepEqual(
    status.items.map((item) => [item.label, item.value, item.color]),
    [
      ['Ligne 1', 'Trafic perturbé', 'warning'],
      ['Bateau-bus 8M', 'Info trafic', 'info'],
      ['Ligne 39', 'Trafic normal', 'success'],
      ['Téléphérique', 'Trafic très perturbé', 'danger'],
      ['Ligne 2', 'Trafic normal', 'success'],
    ],
  );
  // Under way, the heaviest first, then the coming ones, with their period.
  assert.deepEqual(
    cards.items.map((item) => [item.title, item.badge.text, item.subtitle]),
    [
      [
        "Jusqu'au 06/02 : Fermeture annuelle du Téléphérique",
        'Téléphérique',
        'Forte perturbation · depuis 26/11 09:04',
      ],
      ['Ce soir : Travaux bd de Strasbourg - L.1', 'Ligne 1', 'Perturbation · 20:41 → 03/12 00:41'],
      ['Horaires de nuit', 'Bateau-bus 8M', 'Information · 20:41 → 03/12 00:41'],
      [
        'Travaux Pont de la Clue : la ligne 39 est déviée.',
        'Ligne 39',
        'À venir · 04/12 21:41 → 05/12 02:41',
      ],
    ],
  );
  assert.match(cards.items[1].description, /non desservis/);
  assert.equal(cards.items[2].links[0].url, 'https://www.reseaumistral.com/deviation/info.pdf');
  assert.equal(caption.text, 'Mistral · mis à jour à 21:41');
  // Nothing to say.
  const calm = buildTrafficWidget({
    lines: [lines[4]],
    readAt: NOW,
    language: 'es',
    now: NOW,
    timeZone: TZ,
  });
  assertValid(calm, 'calm');
  assert.equal(
    calm.components[2].text,
    'Ningún aviso de tráfico para estas líneas. Mistral · actualizado a las 21:41.',
  );
});

test('messages and settings', () => {
  assertValid(messageContent('Hello'), 'message');
  assert.equal(readCount(undefined, BOARD_COUNT), BOARD_COUNT.default);
  assert.equal(readCount('99', BOARD_COUNT), BOARD_COUNT.max);
  assert.equal(readCount(0, BOARD_COUNT), BOARD_COUNT.min);
  assert.equal(shortDate(Date.parse('2026-12-31T22:59:00Z'), TZ), '31/12');
  assert.equal(shortDate(null, TZ), '');
  assert.equal(dateText(Date.parse('2026-12-02T15:48:00Z'), NOW, TZ), '16:48');
  assert.equal(dateText(Date.parse('2026-12-01T20:31:00Z'), NOW, TZ), '01/12 21:31');
  assert.equal(dateText(null, NOW, TZ), '');
});
