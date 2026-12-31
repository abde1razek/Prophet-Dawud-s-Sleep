# Prophet Dawud Sleep — Node + browser

A local web version of Prophet Dawud Sleep. The Python/Tkinter desktop app is
split into:

- **`engine.js`** — the calculation engine (prayer times, night fractions,
  prayer routines, the seven night models). This is the original engine,
  unchanged and shared with the earlier desktop port.
- **`server.js`** — a small Node HTTP server. It serves the UI and exposes a
  JSON API, and is the only code that calls the AlAdhan prayer-time API.
- **`public/`** — the browser UI (plain HTML, CSS and JavaScript, canvas
  timelines).
- **`data/locations.json`** — the generated country and city index (250
  countries and territories, 148,719 city names), loaded by the server at
  startup.

No npm dependencies are used — only Node built-ins.

## Requirements

- Node.js 18 or newer
- Internet access for the AlAdhan prayer-time API
  (the request is made by the server)

## Run

```bash
cd night-of-dawud-web
npm start
```

Then open <http://127.0.0.1:4173>.

You can also run `node server.js` directly if you do not want to use npm.

### Environment variables

| Variable | Default       | Meaning                          |
| -------- | ------------- | -------------------------------- |
| `PORT`   | `4173`        | HTTP port                        |
| `HOST`   | `127.0.0.1`   | Interface to bind (local only)   |

Example:

```powershell
$env:PORT = "8080"; node server.js
```

## What is implemented

- Bilingual UI. Arabic is the default; the header toggle switches to English
  and back. The layout flips between RTL and LTR, and the choice is remembered
  in `localStorage` under `dawud.lang`.
- Location / calculation-method / date selection and a compact settings form
  (travel time, fall-asleep buffer, sleep-cycle length, Maghrib and Isha
  routines with place, prayer duration and iqama wait). The form is
  collapsible; when collapsed it shows a one-line summary of the current
  choices, and clicking the summary reopens it.
- Complete country and city picker. All 250 countries and territories are
  selectable, with 148,719 city names from a local index. The main city field
  and every comparison-row city field are comboboxes that filter the full list
  as you type (accent- and case-insensitive), support Arrow Up/Down, Enter,
  Escape and click selection, and fall back to an empty-state message when
  nothing matches. For very large countries (the United States has over 16,000
  cities), the dropdown renders the first 120 matches with a hint to keep
  typing, keeping filtering and keyboard navigation fast. Territories with no
  cities in the dataset (Antarctica, Bouvet Island, Heard Island and McDonald
  Islands, and United States Minor Outlying Islands) disable the city field
  with a friendly message instead of sending an empty-city request.
- At home the iqama wait is shown as `0` and locked, because it only applies at
  the mosque; switching back to Mosque restores the last value.
- Night at a glance: night length, half-night, last third, Qiyam window,
  ready-after-Isha and estimated sleep time, shown as icon cards below the
  settings panel.
- Prayer-time strip with the next upcoming prayer highlighted.
- Sticky header with section links (Overview / Models / Compare / Notes) and a
  back-to-top button; the page is usable by keyboard and supports
  reduced-motion and responsive layouts down to phone widths.
- The seven night models as the main screen, each with a canvas timeline:
  - Every model shows its segment labels, summary metrics and a short
    explanation of its calculation rule.
  - Each timeline is horizontally zoomable (100%–200%) with `−` / `+`
    buttons, `Ctrl` + mouse wheel (or trackpad pinch) over the timeline, or
    double-click to toggle between fit and 2×. Wheel zoom keeps the point
    under the pointer in place; a plain wheel still scrolls the page.
  - Hover any segment for its exact start, end and duration.
- Compare up to five locations against all seven models at once. The first row
  is pre-filled with the current location and checked; the remaining rows start
  empty with their city picker and checkbox disabled until a country is chosen.
  Selecting a country loads its cities into the searchable picker without
  auto-selecting a city, and a territory with no cities clears and disables that
  row with a warning. **Use current location** adds the main location if it is
  not already present or re-checks an existing row. The comparison uses the
  current date, calculation method, prayer routines and sleep settings; a
  context bar above the results records those settings, and **Retry** reruns a
  failed or partially failed comparison. Results are grouped by model in compact
  tables showing Maghrib, Isha, Fajr, night length, total sleep, Qiyam, wake
  time, sleep-again time and time awake after Isha. Shared core columns and
  model-specific columns are visually distinguished. If some locations fail,
  the successful ones still render and the failures are listed above the
  tables. Above the model groups, a dependency-free inline SVG line graph
  compares the successful locations across models 1–7. Each location has one
  fixed color and dash pattern with a matching dashed/dotted legend, so lines
  stay distinguishable without color alone. A metric switch changes the plotted
  series between total sleep, Qiyam and time awake after Isha; the choice
  survives language changes and result re-renders. Hovering or tapping a point
  shows a localized tooltip with the location, model and value, and the graph
  mirrors right-to-left layout with labels, legend, tooltips and an accessible
  SVG description. On narrow screens the graph scrolls horizontally inside a
  focusable region while the location column stays pinned in the tables, with a
  short swipe hint for both. Changing shared settings clears stale results and
  shows a localized stale notice; editing a comparison row clears its old
  results until the comparison is run again.
- Friendly failure handling with retries. The server classifies upstream
  timeouts, not-found cities, rate limiting, 5xx responses, network failures
  and malformed payloads into stable user-facing errors, and retries transient
  failures with a short backoff. The browser applies request timeouts, handles
  network/JSON failures, shows the error inline with a visible **Retry** button
  for the failed action (including total or partial comparison failures), and
  translates the messages when Arabic is active.
- Export a selectable monthly report for any month and any of the seven models:
  - The monthly toolbar in the Models section has a month picker, a model
    selector (populated with all seven localized model names), live status text
    and **Export PNG** / **PDF** actions. The month defaults to today's month;
    the model defaults to model 1. Changing the month loads or reuses a cached
    preview; changing the model re-renders the cached report locally without
    another request.
  - The preview panel shows the localized report header and context, summary
    cards (nights analyzed, average/total sleep, average/total Qiyam and
    average time awake after Isha for the selected model), a single-series
    monthly sleep chart, the selected model's daily table, and clear failed-night
    indicators. Partial monthly failures still show successful nights, a warning
    list and a visible **Retry** action; completely failed or invalid requests
    show a localized inline error and **Retry**.
  - **Export PNG** renders a dependency-free offscreen canvas at 2× resolution
    with a dark brand header, month/location/method context, summary cards,
    partial-failure warning when present, daily table and monthly sleep chart,
    then downloads
    `prophet-dawud-sleep-monthly-<YYYY-MM>-<city>-model-<n>.png`.
  - **PDF** opens the browser print dialog with a dedicated light, RTL-aware
    monthly print report (A4 portrait, summary, chart, daily table including
    failed rows and footer). The dedicated print container hides the rest of the
    app, and printing is restored cleanly afterward.
  - Monthly requests are cancelled when shared settings change, invalid months
    are rejected client-side before a request is sent, and stale cache/status is
    cleared on date, method, location, prayer-place, reset and recalc changes.
- Notes, the source hadith and the calculation-method comparison in the page
  footer, including a table of Fajr/Isha angles and the fixed-interval rules
  used by Umm Al-Qura and the Gulf method. All of this content is bilingual.
- Arabic dates, times, durations, country names and timeline labels are
  localized with `Intl` (Latin digits), while city names stay as supplied by
  the engine.

## API

`GET /api/meta`
: Countries, calculation methods (with Fajr/Isha parameters and common
  regions), prayer-calculation reference details, country-name → ISO-code
  lookup used for localized country names, defaults, hadith and project links.

`GET /api/cities?country=Egypt`
: Unique city names embedded for the selected country. Successful responses
  are cached in memory; failed requests are not cached and can be retried.

`POST /api/plan`
: Accepts the settings form as JSON and returns the computed plan. All times in
  the response are epoch milliseconds. The response includes
  `location.countryCode` so the UI can localize the country name. Validation
  errors and classified upstream failures return `{ "ok": false, "error": "..." }`
  with an appropriate HTTP status.

```json
{
  "country": "Egypt",
  "city": "Cairo",
  "method": 5,
  "date": "2026-12-15",
  "travelMinutes": 10,
  "sleepLatency": 10,
  "sleepCycle": 90,
  "maghrib": { "place": "Mosque", "minutes": 10, "iqama": 10 },
  "isha": { "place": "Home", "minutes": 10, "iqama": 0 }
}
```

When `place` is `Home` the UI sends `iqama: 0` and locks the field, because
there is no iqama wait to observe at home.

`POST /api/compare`
: Accepts the same settings plus a `locations` array of up to five
  `{ "country": "...", "city": "..." }` objects. Locations must be complete and
  unique. The response is always a JSON object; locations are computed
  concurrently, and a partial failure still returns HTTP 200:

```json
{
  "ok": true,
  "date": "2026-12-15",
  "results": [
    { "ok": true, "plan": { "location": {}, "core": {}, "models": [] } },
    {
      "ok": false,
      "location": { "country": "Egypt", "city": "Unknown" },
      "error": "Prayer times were not found for this city and date. Try another city or check the spelling."
    }
  ]
}
```

Invalid comparison requests (no locations, more than five, incomplete rows or
duplicates) return HTTP 400 with a friendly `error` message.

`POST /api/month`
: Accepts a `month` in strict `YYYY-MM` format plus the same plan settings as
  `/api/plan` (no `date`). It computes every day in that calendar month and
  returns all seven models for each successful day, so switching models in the
  browser does not require another request. The month is strictly validated
  before any upstream calls. Days are fetched with bounded concurrency (4
  planned days at a time). A partial failure still returns HTTP 200 and includes
  both successful day plans and failed day entries:

```json
{
  "ok": true,
  "month": "2026-12",
  "days": [
    { "date": "2026-12-01", "ok": true, "plan": {} },
    {
      "date": "2026-12-02",
      "ok": false,
      "error": "Prayer-time service timed out. Please try again."
    }
  ]
}
```

Invalid months, unknown methods or invalid settings return HTTP 400 with
`{ "ok": false, "error": "..." }`.

Prayer times are cached in memory for 10 minutes per calendar day/city/country/
method and shared by `/api/plan`, `/api/compare` and `/api/month`. In-flight
lookups for the same day are deduplicated, transient failures are retried, and
only successful lookups and successful city lists are cached. Changing sleep
settings, zooming, switching monthly models or re-running comparisons therefore
does not re-hit the AlAdhan API.

### Upstream error handling

Engine and AlAdhan failures are mapped to stable messages before reaching the
browser:

| Condition | HTTP status | Message |
| --- | --- | --- |
| Upstream timeout | 504 | Prayer-time service timed out. Please try again. |
| HTTP 400/404, not found | 404 | Prayer times were not found for this city and date. Try another city or check the spelling. |
| HTTP 429 | 503 | Prayer-time service is rate limiting requests. Please wait a moment and try again. |
| Other HTTP 5xx | 503 | Prayer-time service is temporarily unavailable (HTTP …). |
| Network / DNS / socket failure | 502 | Could not reach the prayer-time service. Check your internet connection and try again. |
| Malformed/unexpected payload | 502 | Unexpected response from the prayer-time service. Please try again. |

Transient failures are retried on the server with delays of 400 ms and 900 ms
before the error is returned. Error details are logged server-side; the browser
receives only the friendly message. The UI translates these messages to Arabic
and offers a **Retry** action for the failed plan, metadata or city request.

## Data and attribution

The country and city index in `data/locations.json` is derived from the
[Countries States Cities Database](https://github.com/dr5hn/countries-states-cities-database)
by dr5hn, used under the Open Database License (ODbL) v1.0. The attribution is
also shown in the page footer. A copy of the license text is included at
`data/LICENSE-countries-states-cities-database.txt`; the full license is
available at <https://opendatacommons.org/licenses/odbl/1-0/>.

The original dataset keeps every country name exactly as published there. Some
of those names are not the common English form, and the UI deliberately uses
them as-is so they continue to match the upstream prayer-time service (for
example `The Bahamas`, `Congo`, `Democratic Republic of the Congo`,
`Hong Kong S.A.R.`, `Macau S.A.R.`, `Virgin Islands (British)` and
`Virgin Islands (US)`).

## Notes and limitations

- The server and the browser are expected to run on the same machine and in
  the same timezone. Dates are interpreted in the server's local timezone,
  matching the original desktop app.
- City names come from the local dataset and are sent to AlAdhan for geocoding.
  A few small or ambiguously named places may be rejected by the upstream
  service (HTTP 400/404) or resolved to an unexpected timezone. This is a
  limitation of the upstream geocoding data, not of the local picker; the UI
  shows the classified not-found error and lets you retry or choose another
  city.
- The UI is a single page; the settings form values, comparison rows/results,
  monthly preview/cache and timeline zoom reset when the page is reloaded. The
  language preference (`dawud.lang`) and the settings panel's collapsed/expanded
  state (`dawud.settingsOpen`) persist in `localStorage`.
- Native `<input type="date">` follows the browser's own locale for its
  displayed date format; the plan itself uses the ISO date value.
- The PDF export uses the browser's print dialog (choose "Save as PDF" as the
  destination) rather than generating a PDF file on the server.
- Not ported yet: the custom model builder.
- This planner is a scheduling aid, not a religious ruling. Confirm times with
  your local mosque.
