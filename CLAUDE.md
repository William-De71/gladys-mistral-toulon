# CLAUDE.md

Project rules for coding assistants (Claude Code reads this file) and for human
contributors.

## What this is

A Gladys Assistant **external integration** for the Réseau Mistral, the
buses, boat-buses and cable car of Métropole Toulon Provence Méditerranée
(operated by RATP Dev): a Node.js service (Node 22+, ESM, no
build step) that runs in its own sandboxed Docker container and talks to
Gladys through
[`@gladysassistant/integration-sdk`](https://github.com/GladysAssistant/integration-sdk-js),
its only runtime dependency. It reads the official open data of Mistral (no
key, Licence Ouverte 2.0): the timetable (GTFS zip, through the stable link
of data.gouv.fr, kept in /data and asked again daily with
If-Modified-Since), the GTFS-RT trip updates of the whole network
(`feed-rdtpm-toulon.ratpdev.com`, one request for every followed stop) and
the GTFS-RT service alerts (`notify.ratpdev.com`). The passages of the followed stops —
three in the form, up to 10 more added with the "Add a stop" button — come
from the timetable corrected by the real time.
Transport: cloud only.
Dataset: https://transport.data.gouv.fr/datasets/reseau-de-transport-urbain-de-la-metropole-toulon-provence-mediterranee

## Commands

```bash
npm install
npm test                                  # node --test, the built-in runner
node --test test/widgets.test.js          # one file
DEBUG=gladys-integration-sdk npm test     # with the SDK debug logs
npm run lint                              # ESLint
npm run format:check                      # Prettier, as the CI runs it
npm run format                            # Prettier, fix in place
npx github:GladysAssistant/integration-store . --skip-image-check   # store checks
scripts/build-cover.sh                    # cover.jpg from docs/assets/cover.svg
docs/illustrations/render.sh              # docs/assets/widgets.<lang>.png
node .github/scripts/release.mjs next     # the version the next release would get
```

## Architecture

```
index.js                SDK wiring only (new GladysIntegration + createApp)
src/app.js              every handler, registered before connect(); the timers
src/mistral-api.js      HTTP client of the open data of Mistral: GTFS (304), feeds, errors
src/gtfs.js             the GTFS zip (central directory + zlib, stop_times streamed) and its CSV
src/gtfs-rt.js          a GTFS Realtime (Protocol Buffers) decoder, without dependency
src/network.js          lines (bus, boat, cable car), stops (platforms of one name in one place), the timetable
src/departures.js       timetable + trip updates -> passages (real time, delay, cancelled)
src/traffic.js          alerts -> messages (title, periods, weight), the state of a line
src/events.js           scene trigger transitions, payloads, scene action outputs
src/device.js           the stop and line devices and their states
src/widgets.js          departures and traffic dashboard widgets
src/store.js            /data/mistral-toulon.json: network, `seen` (the zip: /data/mistral-toulon-gtfs.zip)
src/time.js             Paris wall-clock times, times of day (TZ), the service day
src/config.js           configuration (three stops + `added_stops`, lines, interval, language)
src/i18n.js             runtime texts, en / fr / de / es
gladys-assistant-integration.json   manifest
docs/{en,fr,de,es}.md   user documentation, re-hosted by the store
docs/illustrations/     generated widget images (render.sh, gen.mjs, render.js)
test/fixtures/          real open data of Mistral, reduced (Licence Ouverte 2.0): GTFS files, two feeds
test/helpers/           the fake Mistral: a zip writer, a GTFS-RT encoder, fetch
.github/scripts/release.mjs         version, changelog, bump (tested in test/)
```

## Rules

- **External ids are forever**, and so is every key users store: device and
  feature external ids (`stop:<stop code>_<line name>_<direction>`, e.g.
  `stop:liberte_1_coupiane`, `line:<line name>`, e.g. `line:8m`, `line:t`;
  the stop code is the slug of the stop name, another place of the same slug
  gets "-2", "-3"… in the order of its smallest platform id),
  feature `category` / `type` / `unit` / `min` / `max` / `step`, the keys of
  `config_schema`, `actions`, the widgets and their settings, scene triggers
  (fields, options, variables) and scene actions (fields, outputs), and the
  internal config keys `added_stops` (`[{ stop, line, direction }]`, stored as
  stop codes and route ids) and `last_language`. `test/structure.test.js`
  compares them to `test/fixtures/discovery.baseline.json`: never update the
  baseline to make a test pass without a documented migration.
- **Category / type pairs.** The next passage and the line traffic are `text`
  / `text`, the waits and the delay `duration` / `integer` in minutes (0-180,
  0-120), the count of messages `counter-sensor` / `integer` (0-20). Without a
  passage the waits are not published (a 0 would announce a bus now); without
  real time the delay is not published.
- **`should_poll` stays false**: the integration reads on its own timer — the
  trip updates of the network in ONE request for every followed stop every
  `interval` (30 s to 5 min, 1 min by default; 10 min while no stop announces
  anything in the next half hour); the alerts every 5 min; the timetable
  daily after 04:00 (If-Modified-Since: 304 when unchanged). A widget or a
  scene action reuses a reading of less than 90 s.
- **Memory.** The container has 256 MB: stop_times.txt (20 MB inflated) is
  inflated as a stream and scanned line by line, never held whole, and only
  the rows of the followed platforms are kept; the heap is bounded in the
  Dockerfile (measure a real reading: `docker run -m 256m`).
  The timetable of the stops lives in memory only (eight service days),
  rebuilt from the zip each day and when a stop is added.
- **Times.** GTFS times count from the noon of the service day in Paris minus
  12 hours (`serviceStart()`), beyond 24:00 after midnight; GTFS-RT times are
  Unix seconds. Never parse a GTFS time as a wall-clock time.
- **Real time.** A trip update is matched by trip id (the GTFS and the
  GTFS-RT share them), a platform by its id and the estimate closest to the
  timetable (the feed has no stop_sequence; loop lines call twice). A platform without an estimate takes
  the delay of the platform before it. A cancelled trip or a skipped platform
  is a cancelled passage (left out of the waits, shown in the widget, fired
  once by `departure_cancelled`). Without a trip update, the timetable only
  (say it: "(timetable)"). Never invent a delay.
- **Traffic.** The state of a line is its heaviest alert under way: by its
  effect when set, else by its words (`traffic.js`); `normal` without one.
  Mistral sets REDUCED_SERVICE on the closing of a whole line ("Fermeture
  annuelle du Téléphérique … indisponible"): words of a stop raise a
  disrupted effect to major. An alert counts during one of its periods; one
  starting in the next three days is "coming". A header that reads as a code
  gives way to the first sentence of the description.
- **Lines and headsigns.** Route types 3 bus, 4 boat (8M, 18M, 28M), 6 the
  cable car of the Mont Faron (line "T"). The headsigns "Direction_Faron"
  lose their prefix, "Aller" / "Retour" (school runs) become the last stop
  (`gtfs.js`). Lines are typed "1", "ligne 1", "U", "8M", "bateau 8",
  "téléphérique" / "Faron". Route ids are "0001", "8M": devices use the line
  name, never the route id.
- **Events once.** `seen` (in /data) remembers the reminders fired and the
  cancellations reported per stop, the state and messages of each followed
  line. The first reading of a stop or a line is a baseline: nothing fires. A
  scene action or a widget never fires an event.
- **Data licence.** Licence Ouverte 2.0: keep "Mistral" and the time of the
  reading visible in the widgets, and the credit (Réseau Mistral, Métropole
  Toulon Provence Méditerranée) in the README, the docs and NOTICE.
- **The container rootfs is read-only.** Write only under `/data`.
- **Four languages.** Every user-facing text (manifest, runtime messages in
  `src/i18n.js`, `docs/*.md`, README) exists in English, French, German and
  Spanish. `test/i18n.test.js` checks it. Names of stops, destinations and the
  traffic messages stay in French.
- **Widget images.** After any change to the content of a widget, run
  `docs/illustrations/render.sh` again and look at the four PNG files.
- **Versions belong to the Release workflow**: never edit `version` in
  `package.json`, the lockfile or the manifest, nor the `docker_image` tag.
  The version stays below 1.0.0 until the maintainer runs the Release workflow
  with `release-as: 1.0.0`.
- **Changelog.** Never edit CHANGELOG.md by hand, it is generated at the
  release. Write the PR title as the line the user will read.
- **Commits and PR titles** follow Conventional Commits, in English: `feat` ->
  minor, `fix` / `perf` -> patch, `!` or `BREAKING CHANGE:` -> major (minor
  below 1.0.0); `docs`, `chore`, `ci`, `test`, `style`, `refactor`, `build`
  release nothing.
- **Manifest.** Texts are objects `{ "en", "fr", "de", "es" }`; the catalog
  `description` holds 10 to 100 characters per language; the file stays under
  100 KB. `gladys_version` is `>=5.3.0` (widgets, scene triggers, catalog
  `keywords` and `countries`). Transport: `["cloud"]`. No permission, no
  secret.
- **Forum drafts** (`.github/forum-*.md`) are never committed.
- **Style.** Prettier formats, ESLint catches mistakes. Comments explain why,
  in English. Tests never touch the network (the fake API of
  `test/helpers/fixtures.js`).
