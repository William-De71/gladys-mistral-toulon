import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  plainText,
  titleOf,
  linkOf,
  readableHeader,
  alertState,
  messageOf,
  parseTraffic,
  messageAt,
  lineTraffic,
  seriousMessages,
} from '../src/traffic.js';
import { decodeFeed } from '../src/gtfs-rt.js';
import { ALERTS, NOW, rawAlert } from './helpers/fixtures.js';

const HOUR = 3600;
const now = NOW / 1000;

test('texts: plain, a title, a link', () => {
  assert.equal(plainText(' Ligne 6 <br/>déviée\r\n\n  ce soir '), 'Ligne 6\ndéviée\nce soir');
  assert.equal(
    titleOf('', 'La ligne 98 est déviée par les avenues du 8 mai 1945. Arrêts non desservis…'),
    'La ligne 98 est déviée par les avenues du 8 mai 1945.',
  );
  assert.equal(
    linkOf('https://www.reseaumistral.com/deviation/a b.pdf'),
    'https://www.reseaumistral.com/deviation/a%20b.pdf',
  );
  assert.equal(linkOf('http://insecure.fr'), '');
  // A header that reads as an internal code gives way to the text; dates do not.
  assert.equal(readableHeader('    TR/L17/Dev/ TRL17Dev- 17DEV  2 SENSRUGBY'), false);
  assert.equal(readableHeader('Les 25/12/26 & 01/01/27 : Horaires Exceptionnels'), true);
  assert.equal(readableHeader('Du 30/11 au 03/12 : Travaux Pont de la Clue à La Garde'), true);
});

test('the weight of an alert: its effect, its severity, else its words', () => {
  const state = (fields, text = '') => alertState(rawAlert(fields), text);
  assert.equal(state({ effect: 1 }), 'major');
  assert.equal(state({ effect: 4 }), 'disrupted');
  assert.equal(state({ effect: 6 }), 'info');
  assert.equal(state({ severity: 4 }), 'major');
  // Mistral says REDUCED_SERVICE for a line closed for the winter.
  assert.equal(state({ effect: 2 }, 'Le téléphérique est indisponible.'), 'major');
  assert.equal(state({ effect: 2 }, 'La ligne 6 est limitée à Malvallon.'), 'disrupted');
  assert.equal(state({ effect: 5 }, 'Aucun bateau ce soir.'), 'info');
  assert.equal(state({}, 'Aucun bateau entre Toulon et La Seyne.'), 'major');
  assert.equal(state({}, 'La ligne 1 est déviée.'), 'disrupted');
  assert.equal(state({}, 'Arrêts non desservis dans les 2 sens.'), 'disrupted');
  assert.equal(state({}, 'Nouvel arrêt Colibris.'), 'info');
});

test('the real alerts of Mistral: the cable car closed, works under way', () => {
  const traffic = parseTraffic(decodeFeed(ALERTS));
  assert.equal(traffic.messages.length, 12);
  assert.deepEqual(
    traffic.messages.find((message) => message.lineIds.includes('T')),
    {
      id: '594690c4-1e63-4f18-b0c4-a58ad8473757',
      lineIds: ['T'],
      state: 'major',
      title: "Jusqu'au 06/02 : Fermeture annuelle du Téléphérique",
      text:
        'Le téléphérique est indisponible dans le cadre de sa fermeture annuelle.\n' +
        '✅ Réouverture prévue le samedi 6 février 2027.\nMerci de votre compréhension.',
      url: '',
      periods: [{ start: 1795680240000, end: 1801953900000 }],
      hours: '',
    },
  );
  // A header with dates stays the title.
  assert.ok(
    traffic.messages.some(
      (message) => message.title === 'Les 25/12/26 & 01/01/27 : Horaires Exceptionnels',
    ),
  );
  const cableCar = lineTraffic(traffic, 'T', NOW);
  assert.deepEqual([cableCar.state, cableCar.since], ['major', 1795680240000]);
  const line98 = lineTraffic(traffic, '0098', NOW);
  assert.equal(line98.state, 'disrupted');
  assert.deepEqual(
    line98.messages.map((message) => message.title),
    [
      'Du 30/11 au 03/12 : Travaux Pont de la Clue à La Garde',
      'Du 24/08 au 18/12: Travaux rue Jacques Prévert - La Garde',
    ],
  );
  assert.equal(lineTraffic(traffic, 'U', NOW).state, 'info');
  // The Christmas market of Le Revest (6 December) is more than three days
  // away: neither under way nor coming.
  assert.deepEqual(lineTraffic(traffic, '0006', NOW), {
    state: 'normal',
    since: null,
    messages: [],
    upcoming: [],
  });
  const sunday = lineTraffic(traffic, '0006', Date.parse('2026-12-06T10:00:00+01:00'));
  assert.equal(sunday.state, 'disrupted');
  assert.equal(lineTraffic(traffic, '8M', NOW).state, 'normal');
});

test('a platform alert concerns the lines calling there', () => {
  const message = messageOf(rawAlert({ routeIds: [], stopIds: ['TOPTOS'] }), (stopId) =>
    stopId === 'TOPTOS' ? ['8M', '18M', '28M'] : [],
  );
  assert.deepEqual(message.lineIds, ['8M', '18M', '28M']);
  // No line at all: dropped.
  assert.deepEqual(parseTraffic({ alerts: [rawAlert({ routeIds: [] })] }).messages, []);
});

test('periods: under way, coming, over; the state of a line', () => {
  const base = messageOf(rawAlert());
  assert.equal(messageAt(base, NOW).coming, false);
  assert.equal(messageAt({ ...base, periods: [] }, NOW).start, null);
  assert.equal(
    messageAt(
      { ...base, periods: [{ start: (now - 5 * HOUR) * 1000, end: (now - HOUR) * 1000 }] },
      NOW,
    ),
    null,
  );
  const traffic = parseTraffic({
    alerts: [
      rawAlert({ id: 'detour' }),
      rawAlert({ id: 'cut', effect: 1, periods: [{ start: now - 600, end: null }] }),
      rawAlert({
        id: 'soon',
        header: 'Concert au Zénith',
        description: 'Desserte renforcée.',
        periods: [{ start: now + 24 * HOUR, end: now + 28 * HOUR }],
      }),
      rawAlert({ id: 'later', periods: [{ start: now + 5 * 24 * HOUR, end: null }] }),
    ],
  });
  const line = lineTraffic(traffic, '0001', NOW);
  assert.equal(line.state, 'major');
  assert.equal(line.since, NOW - 600000);
  assert.deepEqual(
    line.messages.map((m) => m.id),
    ['cut', 'detour'],
  );
  assert.deepEqual(
    line.upcoming.map((m) => m.id),
    ['soon'],
  );
  assert.equal(seriousMessages(line).length, 2);
  assert.equal(lineTraffic(traffic, '0002', NOW).state, 'normal');
  assert.equal(lineTraffic(null, '1', NOW).state, 'unknown');
  const info = parseTraffic({ alerts: [rawAlert({ effect: 6 })] });
  assert.deepEqual(
    [lineTraffic(info, '0001', NOW).state, lineTraffic(info, '0001', NOW).since],
    ['info', null],
  );
});
