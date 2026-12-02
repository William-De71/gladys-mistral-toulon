// Builds the widget contents of the illustrations with the integration's own
// code: node gen.mjs <repo> <out.json> (run by render.sh)
//
// The two widgets on a real Wednesday evening in Toulon: the open data of
// Mistral read on 2026-12-02 at 21:41 and kept in test/fixtures (the GTFS of
// Liberté, the trip updates and the 12 alerts of that minute) go through the
// real code (src/gtfs.js, src/departures.js, src/traffic.js) and the real
// widget builders (src/widgets.js). One thing is added to show what the
// departures widget does: the 22:41 bus 2 towards La Seyne is marked
// cancelled (no trip was cancelled at Liberté that evening). The traffic
// widget shows the real alerts: works on line 39, the yearly closing of the
// cable car, the boat-buses without an alert.
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const [repo, out] = process.argv.slice(2);
const load = (path) => import(pathToFileURL(`${repo}/${path}`).href);
const { buildDeparturesWidget, buildTrafficWidget } = await load('src/widgets.js');
const { parseTraffic, lineTraffic } = await load('src/traffic.js');
const { LANGUAGES } = await load('src/i18n.js');
const { NOW, TZ, fixturePassages, ALERTS } = await load('test/helpers/fixtures.js');
const { decodeFeed } = await load('src/gtfs-rt.js');
const manifest = JSON.parse(readFileSync(`${repo}/gladys-assistant-integration.json`, 'utf8'));

const passages = await fixturePassages('Liberté');
// The second bus 2 towards La Seyne cancelled (added, see above).
const seyne = passages.filter((p) => p.line === '2' && p.destination === 'La Seyne');
seyne[1].cancelled = true;
const traffic = parseTraffic(decodeFeed(ALERTS));
const LINES = [
  { id: '0001', name: '1', mode: 'bus' },
  { id: '0039', name: '39', mode: 'bus' },
  { id: '8M', name: '8M', mode: 'boat' },
  { id: '18M', name: '18M', mode: 'boat' },
  { id: '28M', name: '28M', mode: 'boat' },
  { id: 'T', name: 'T', mode: 'cable' },
];
const lines = LINES.map((line) => ({ line, traffic: lineTraffic(traffic, line.id, NOW) }));

const contents = {};
for (const language of LANGUAGES) {
  contents[language] = {
    departures: buildDeparturesWidget({
      title: 'Liberté',
      passages,
      readAt: NOW,
      count: 8,
      language,
      now: NOW,
      timeZone: TZ,
    }),
    traffic: buildTrafficWidget({
      lines,
      readAt: NOW - 2 * 60 * 1000,
      language,
      now: NOW,
      timeZone: TZ,
    }),
  };
}
const widgets = Object.fromEntries(
  manifest.widgets.map((w) => [w.key, { icon: w.icon, label: w.label }]),
);
writeFileSync(out, JSON.stringify({ now: NOW, widgets, contents }));
