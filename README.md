# Gladys Mistral Toulon

**English** · [Français](README.fr.md) · [Deutsch](README.de.md) · [Español](README.es.md)

[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)
[![Latest release](https://img.shields.io/github/v/release/William-De71/gladys-mistral-toulon?sort=semver)](https://github.com/William-De71/gladys-mistral-toulon/releases)
[![CI](https://img.shields.io/github/actions/workflow/status/William-De71/gladys-mistral-toulon/release.yml?branch=main&label=CI)](https://github.com/William-De71/gladys-mistral-toulon/actions/workflows/release.yml)
[![Gladys](https://img.shields.io/badge/Gladys-%E2%89%A5%205.3.0-2f6fb5)](https://gladysassistant.com)

![Mistral Toulon for Gladys Assistant](cover.jpg)

[Gladys Assistant](https://gladysassistant.com) external integration for the **Réseau Mistral**, the buses, boat-buses and cable car of Toulon: the next departures at your stops, corrected in real time, with their delay and the cancelled trips, and the traffic of your lines, with scenes and dashboard widgets. It reads the official open data of Mistral (GTFS and GTFS-RT), without an account or a key.

User documentation: [English](docs/en.md) · [Français](docs/fr.md) · [Deutsch](docs/de.md) · [Español](docs/es.md).

> Community integration, not affiliated with nor endorsed by the Réseau Mistral, RATP Dev or Métropole Toulon Provence Méditerranée.

## Features

- **One device per followed stop** (three in the form, up to 10 more with the **Add a stop** button), typed by name or by platform id, and filtered by **line** and **direction**: next departure, wait of the next two departures, delay of the next one.
- **One device per followed line** (up to six), buses, boat-buses and the cable car: its traffic state (normal, traffic information, disrupted, heavily disrupted) from the alerts of Mistral, and the messages under way.
- **Real time**: the estimated time and the delay a little before the trip leaves, the timetable otherwise (marked as such), the cancelled trips and the stops not served.
- **5 scene triggers**, **2 scene actions** and **2 dashboard widgets** (below).
- **One request for every followed stop**: the real time of the whole network every minute by default (30 s to 5 min, every 10 min at night when nothing is announced), the alerts every 5 minutes, the timetable once a day only when it changed (kept in `/data`).
- Configuration buttons: test the connection, find a stop (platform ids, lines), add / remove / list stops, diagnostic.
- Four languages everywhere: English, French, German, Spanish.

## How it works

![Architecture: Gladys talks to the integration container, which reads the open data of Mistral over the internet (illustration)](docs/assets/architecture.svg)

```mermaid
flowchart LR
  G[Gladys Assistant] <-->|REST /api/integration/v1/* + WebSocket| I[gladys-mistral-toulon container]
  I -->|HTTPS, no key| A[www.data.gouv.fr<br/>GTFS zip]
  I -->|HTTPS, no key| R[feed-rdtpm-toulon.ratpdev.com<br/>notify.ratpdev.com<br/>trip updates, alerts]
  I --- D[(/data<br/>timetable zip, lines, stops, events seen)]
```

At start, the integration downloads the timetable (the GTFS zip, 4.4 MB, through the stable link of data.gouv.fr) and keeps it in `/data`; the next days it asks for it again with `If-Modified-Since` and only downloads a new one. It reads the lines (`routes.txt`: buses, the boat-buses 8M, 18M, 28M and the cable car of the Mont Faron) and gathers the platforms of one name in one place into a stop (`stops.txt`: "Liberté" holds the platforms of both directions; "Gendarmerie" exists in two places, so two stops). It then resolves what you typed: "bateau 8" is the line `8M`, "liberte" the stop Liberté, "TOLIBN" the stop of that platform. From the zip it extracts the departures of the followed stops over eight days (`stop_times.txt` is inflated as a stream and read line by line, without ever holding its 20 MB in memory). On its own timer it reads the trip updates of the whole network (one request whatever the number of stops) and corrects each departure of its trip with the estimate of the platform; every 5 minutes it reads the alerts. Each reading is compared with the previous one to fire the scene triggers.

```mermaid
sequenceDiagram
  participant U as User
  participant G as Gladys
  participant I as Integration
  participant A as Open data of Mistral
  I->>A: GTFS zip (once a day, If-Modified-Since)
  I->>G: discovered devices (stops, lines)
  U->>G: creates "Mistral Liberté (1 → Coupiane)"
  G->>I: device-created
  loop every minute (real time), 5 minutes (alerts)
    I->>A: trip updates (whole network), alerts
    A-->>I: GTFS-RT feeds
    I->>G: states (next departure, waits, delay, traffic)
    I->>G: scene events (leaving soon, cancelled, disrupted, new message…)
  end
  G->>I: widget-get / scene action
  I-->>G: content from the last reading (read again if older than 90 s)
```

### Transport

Cloud only (`"transports": ["cloud"]`): the catalog shows the cloud badge. The integration contacts `www.data.gouv.fr` / `static.data.gouv.fr` (timetable), `feed-rdtpm-toulon.ratpdev.com` (real time) and `notify.ratpdev.com` (alerts). There is no local alternative, so there is no "prefer the local connection" button.

## Devices and features

| Device                              | Feature                      | Category / type              | Values                                                                      |
| ----------------------------------- | ---------------------------- | ---------------------------- | --------------------------------------------------------------------------- |
| Mistral \<stop\>                    | Next passage                 | `text` / `text`              | "1 → Coupiane · 3 min (+2 min late)"                                        |
| Mistral \<stop\>                    | Wait, wait for the following | `duration` / `integer`       | 0 … 180 min                                                                 |
| Mistral \<stop\>                    | Delay of the next passage    | `duration` / `integer`       | 0 … 120 min                                                                 |
| Mistral line / boat-bus / cable car | Traffic                      | `text` / `text`              | "Disrupted traffic: Du 30/11 au 03/12 : Travaux Pont de la Clue à La Garde" |
| Mistral line / boat-bus / cable car | Traffic messages under way   | `counter-sensor` / `integer` | 0 … 20                                                                      |

Without any departure in the next three hours, the stop shows the first departure of the morning, with its day ("1 → Beaucaire · tomorrow 05:10 (timetable)"); the delay is published only for a departure followed in real time.

## Scene triggers, actions and widgets

![The two widgets: the next departures at Liberté and the traffic of the boat-buses and of bus lines (generated illustration, not a screenshot)](docs/assets/widgets.en.png)

**Scene triggers** (once per transition; the first reading is a reference and fires nothing):

- **Departure soon**: a departure at a followed stop leaves in 2, 3, 5, 10, 15 or 20 minutes, on its real-time estimate. Filters: stop, minutes.
- **Departure cancelled**: a trip of the next hour at a followed stop is cancelled or does not serve it. Filter: stop.
- **Line disrupted**: a followed line becomes disrupted or heavily disrupted. Filter: line.
- **Back to normal**: no disruption under way on the line any more. Filter: line.
- **New traffic message**: Mistral publishes an alert about a followed line, under way or coming. Filters: line, kind (information, disruption, heavy disruption).

**Scene actions**: **next departures** of a stop (line, destination, wait, time, real time or not, delay, the following one, a sentence) and **traffic of a line** (state, messages, latest message, a sentence).

**Widgets**: **Mistral departures** (a followed stop, several in one list, or any stop typed in the settings) and **Mistral traffic** (the followed lines, the ones typed, or the three boat-buses by default).

Examples:

- When **the boat-bus 8M towards La Seyne leaves Ponton Toulon in 10 minutes** → light the hall lamp in green.
- When **a departure of your stop is cancelled** or **line 1 is diverted** → send `{{triggerEvent.data.summary}}` to your phone.
- Every weekday at 7:30 → **read the next departures** of your stop and have the `summary` spoken by the kitchen speaker.

## Requirements

- Gladys Assistant **5.3.0** or later (widgets and scene triggers of external integrations, catalog keywords and countries of Gladys 5.3). Older instances cannot install the integration.
- Nothing else: the open data of Mistral need neither an account nor a key.

## Installation

- **From the store** of Gladys (Integrations → External integrations), in one click, once indexed.
- **From the repository URL**: `https://github.com/William-De71/gladys-mistral-toulon`.
- **Developer mode**: build the image locally (`docker build -t gladys-mistral-toulon .`) and install it from Gladys.

## Configuration

| Field                    | Description                                                                             |
| ------------------------ | --------------------------------------------------------------------------------------- |
| Stop (1 to 3)            | A name as written on the stop ("Liberté", "Ponton Toulon") or a platform id ("TOLIBN"). |
| Line                     | "1", "U", "8M" or "bateau 8", "téléphérique". Empty: every line of the stop.            |
| Direction                | Words of the destination: "Coupiane", "La Seyne \| Sablettes". Empty: both.             |
| Followed lines           | Up to six, separated by commas: "1, 8M, 28M, T".                                        |
| Reading of the real time | 30 s, 1 min (default), 2 min or 5 min.                                                  |
| Language of the texts    | Device names, scene summaries and outputs.                                              |

Buttons: **Test the connection**, **Find a stop** (platform ids and lines of each stop found), **Add a stop**, **Remove a stop**, **List the stops** (the stops beyond the three of the form, kept in the Gladys configuration) and **Diagnostic** (writes the stops, lines, timetable kept, last departures, errors and requests to the Logs tab).

## Usage

1. Enter one to three stops — more with **Add a stop** — (with their line and direction if you wish) and the lines to follow, then save.
2. In the **Discover** tab, create the "Mistral …" devices.
3. Add the **Mistral departures** and **Mistral traffic** widgets to a dashboard, and build scenes with the triggers above.

## Development

```bash
npm install
npm test                       # node --test, never touches the network
npm run lint && npm run format:check
npx github:GladysAssistant/integration-store . --skip-image-check
scripts/build-cover.sh         # cover.jpg from docs/assets/cover.svg
docs/illustrations/render.sh   # docs/assets/widgets.<lang>.png
node .github/scripts/release.mjs next
```

Locally, the SDK reads `GLADYS_HOST_API_URL`, `GLADYS_INTEGRATION_TOKEN` and `GLADYS_INTEGRATION_SELECTOR`; `MISTRAL_GTFS_URL`, `MISTRAL_TRIP_UPDATES_URL` and `MISTRAL_ALERTS_URL` point the integration to other sources (a mock); `DEBUG=gladys-integration-sdk` shows the SDK logs and checks every widget content. The tests use real open data of Mistral, reduced (`test/fixtures/`, Licence Ouverte 2.0): the zip is built and the feeds encoded by `test/helpers/fixtures.js`. The rules of the project are in [CLAUDE.md](CLAUDE.md).

## Release process

![Release pipeline (illustration)](docs/assets/release-pipeline.svg)

Every merge on `main` runs the CI, then computes the version from the [Conventional Commits](https://www.conventionalcommits.org/) since the last tag: `feat` → minor, `fix` / `perf` → patch, `!` or `BREAKING CHANGE` → major (a minor below 1.0.0); `docs`, `chore`, `ci`, `test`, `style`, `refactor`, `build` alone publish nothing. The changelog section is generated, the tag pushed, the multi-architecture image built, then `main` receives the release commit, the GitHub Release is created and a last job checks the public image, the store validator and the topic.

- The pull request title becomes the squash commit, then the changelog line: write it in English, for the user (`pr-title.yml` checks it). Never edit `CHANGELOG.md` by hand.
- 1.0.0 is a decision: Actions → Release → Run workflow with `release-as: 1.0.0`. `dry-run` shows the version and the notes without publishing.
- **Protected branch**: rulesets require a pull request on `main` and lock the `v*` tags; only the maintainer and deploy keys get through. The release pushes with the deploy key of the `release` environment (secret `RELEASE_DEPLOY_KEY`, `main` only): a run from another branch never gets it. `build.yml` and `github-release.yml` do not start on a tag: the release calls them, or run them by hand (Actions → Run workflow, with `version` for the image) to finish a release.
- After the first release, make the `ghcr.io` package public (Package settings → Change visibility), or Gladys cannot pull it.

## Troubleshooting

See [docs/en.md](docs/en.md#troubleshooting). Report issues with the versions of Gladys and of the integration, the stop or line concerned, and the lines of the **Diagnostic** button.

## Contributing

Issues and pull requests are welcome. Run `npm run format:check && npm run lint && npm test` before opening a pull request, and keep every external id and stored key unchanged (see [CLAUDE.md](CLAUDE.md)).

## Security

See [SECURITY.md](SECURITY.md): report vulnerabilities privately. The integration needs no secret: it only reads public open data, and runs read-only, as a non-root user, in its container.

## Screenshots to come

The images above are illustrations, not screenshots. Real screenshots will go in `docs/assets/screenshots/` (PNG, 1280 × 800): `configuration.png`, `discovery.png`, `device.png`, `scene.png`.

## License

[Apache License 2.0](LICENSE) — see also [NOTICE](NOTICE). The timetable, the real time and the alerts are open data of the Réseau Mistral (Métropole Toulon Provence Méditerranée) under the [Licence Ouverte 2.0 (Etalab)](https://www.etalab.gouv.fr/licence-ouverte-open-licence/): the widgets show the source and the time of each reading. Thanks to the Gladys documentation and SDK, and to Métropole Toulon Provence Méditerranée for publishing these data in real time.
