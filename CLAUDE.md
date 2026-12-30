# CLAUDE.md — agent guide for **Safe to Go — Mandø**

Mobile-first site telling visitors whether it's safe to cross the Låningsvej
causeway to Mandø right now, for how long, and when the next window opens.
Data comes from DMI (measured water level + astronomical tide + DKSS storm-surge
forecast). See `README.md` for the product/deploy walkthrough; this file is the
fast path for working in the code.

## Stack
- **Frontend:** Vue 3 + `<script setup>` TS, Vite, Pinia, vue-router, vue-i18n.
- **Backend:** Supabase (Postgres + Auth + Edge Functions + cron). No custom server.
- **Hosting:** Vercel (frontend), Supabase (DB/functions).

## Commands
- `npm run dev` — local dev server (Vite).
- `npm run build` — `vue-tsc -b && vite build`. **Run this before shipping**; it typechecks + builds.
- `npm run typecheck` — `vue-tsc -b` only.
- `npm run find-stations` — re-discover DMI station IDs (keyless).
- No test runner / linter is configured. To sanity-check pure logic in `src/lib`
  (e.g. `tide.ts`), bundle it and run under node:
  `npx esbuild src/lib/tide.ts --bundle --format=esm --outfile=<scratch>/tide.mjs` then import it.

## Deploying to production
Two independent systems. **Do the DB migration first, then push git** (migrations
here are written to be backward-compatible so either order is safe, but keep this habit).

1. **Migrations → Supabase.** Project is already linked (`supabase/.temp/linked-project.json`,
   ref `eslsgbnrrpjrcqpupxhp`). The CLI needs auth per machine/session: `npx supabase login`
   (interactive) or `SUPABASE_ACCESS_TOKEN` in the environment — without it, `db push`,
   `functions deploy` and `projects` commands fail with "Access token not provided".
   - Apply: `npx supabase db push --yes` (the `--yes` global flag skips the confirm prompt).
   - Check state: `npx supabase migration list --linked` and `npx supabase db push --dry-run`
     ("Remote database is up to date" = nothing pending). Each migration runs in a transaction.
   - `npx supabase db query` connects to the **local** DB by default (fails if none running) —
     don't rely on it to inspect prod.
2. **Frontend → Vercel.** Vercel auto-deploys on push to GitHub `main`
   (`origin` = `github.com/DavidSGrady/safe-to-go`). There is **no** separate deploy step —
   `git push origin main` IS the production deploy. `vercel.json` only sets SPA rewrites.
   - Prod env vars live in Vercel: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (anon key only).
     The `api/conditions.ts` serverless function reads those **same two** vars via `process.env` — no
     service-role key. `api/visit.ts` additionally needs `VISIT_TOKEN` and `VISIT_PEPPER` (see
     "Visitor counting" below); neither is a `VITE_` var, so neither reaches the browser bundle.
     `vercel.json`'s SPA rewrite excludes `/api/` so the functions aren't swallowed by the catch-all.
   - **Verify a deploy shipped:** `/admin` shows a "Live build" footer with the commit SHA
     (links to the GitHub commit) + build time, baked in via Vite `define` in `vite.config.ts`
     (`__COMMIT_SHA__` from `VERCEL_GIT_COMMIT_SHA`, `__BUILD_TIME__`; typed in `src/build-info.d.ts`).

### Migration conventions & gotchas
- Files: `supabase/migrations/YYYYMMDD000000_name.sql`, applied in filename order.
- After **adding or dropping columns** on a table in the Realtime publication
  (`safety_rules` is one), refresh it or Realtime keeps a stale column list and errors:
  ```sql
  alter publication supabase_realtime drop table public.safety_rules;
  alter publication supabase_realtime add table public.safety_rules;
  ```
- The `safety_rules` audit trigger `public.log_rule_change()` hardcodes the column
  list in two `jsonb_build_object(...)` calls — update it whenever rules columns change.
- **Zero-downtime rule:** the live frontend and the DB roll out at different times.
  Don't drop/rename a column the currently-deployed frontend still SELECTs in the same
  migration that ships the new frontend — keep the old column (nullable, old checks dropped)
  and remove it in a later migration once all clients are on the new build. That's why
  `safe_max_cm` still exists as a vestigial column (see below).

## Architecture map
- `src/lib/tide.ts` — **the safety algorithm** (pure, no I/O). `computeStatus()` is the
  entry point; `findWindows()` scans the forecast curve for safe windows; `buildPredictionCurve()`
  interpolates DMI data. Everything downstream derives from its `StatusResult`.
- `api/conditions.ts` — **the public read path** (Vercel serverless function, outside the Vite bundle).
  Returns every station's raw rows + `safety_rules` as one JSON bundle, cached at Vercel's edge for
  5 min (`s-maxage=300`), so **Supabase egress no longer scales with traffic** — it sees ~1 read per
  cache period regardless of visitor count. Deliberately a dumb proxy (raw rows, no interpretation) so
  the safety algorithm has exactly one implementation. Pages PostgREST in 1000-row chunks, since a
  single response is capped at 1000 rows — which used to silently truncate the 8-day tide series to ~7
  days. Its `select=` lists must track `src/lib/api.ts`; the forecast in particular needs
  `source, generated_at`.
- `src/lib/api.ts` — row→type mapping + demo-mode fallback. Maps snake_case DB rows ↔ camelCase types.
  `fetchConditions(bypassCache)` reads the cached bundle and is the path the app normally takes.
  `fetchReadings/fetchPredictions/fetchForecast/fetchRules` are the **direct-Supabase fallback** for when
  the route is unavailable (demo mode, plain `vite dev`, Vercel function failure); they take a
  `stationId` and filter by `station_id`. Both paths share the same mappers so they can't drift.
- `src/lib/stations.ts` — the measuring stations (`STATIONS`: Mandø `9007101`, Ribe Kammersluse `9006701`).
  Both are valid crossing gauges; **thresholds are shared (v1)**. The `id` is the DMI observation
  stationId and the key for readings/predictions/forecast rows in Postgres.
- `src/lib/types.ts` — `SafetyRules`, `StatusResult`, `SafeWindow`, etc.
- `src/lib/demo.ts` — synthetic tide used when Supabase env vars are absent (**demo mode**).
- `src/stores/status.ts` — Pinia: polls/refreshes **all stations'** data (per-station maps),
  holds the effective `now`, and the selected station set (`selectedStationIds`, persisted in
  localStorage). `statusByStation` computes a `StatusResult` per station; `status` is the
  **primary** — the single selected one, or the most-cautious when several are selected (so we
  never under-warn), tracked by `primaryStationId`. `readings/predictions/forecast` are exposed as
  the primary station's series (used by the admin threshold preview). Also owns the **admin preview
  offset** (`previewOffsetMin` / `setPreviewOffset`): `now` is a computed `realNow + offset`, so
  overriding it time-travels the whole page.
- `src/stores/auth.ts` — Supabase auth; `isAdmin` = `profiles.role === 'admin'`.
- `src/pages/` — `DataPage` (**the public front page at `/`**; `/data` redirects there),
  `HomePage` (the verdict page, parked at `/status` while it's iterated on with users),
  `DisplayPage` (`/display`, shop kiosk), `AdminPage` (threshold tuning, gated), `LoginPage`.
- `/tidevand` (`api/tidevand.ts` → `src/tide-pages/today.ts`) and `/tidevand-2027` (`year.ts`, emitted at build by
  `seo/plugin.ts`): finished Danish HTML for search engines and AI crawlers, which can't read the numbers in the app.
  The first gets its windows and levels from `src/lib/stationView.ts` (shared with the phone widgets), so times match
  `/`. Never put crossing times beyond DMI's forecast on them. Counted as route `other`. Next year's table:
  `node scripts/fetch-tides.mjs 2028`, then the import in `seo/plugin.ts`, `TIDE_YEAR`, `sitemap.xml` and `llms.txt`.
- Text for Google and AI answers: `seo/about.da.json` (below the footer on `/`; its first sentence is what Google shows
  as our result) plus today's windows from `src/tide-pages/answer.ts`, put into `#seo-today` by `FrontPage.vue`. Google
  shows copies that are days old, so never write "you can drive now" there: always the date and the hour it was calculated.
- `/next-v5`, `/next-v6` (`NextV5Page`, `NextV6Page`, shared code in `src/next/`) — **proposals for
  returning visitors**, `noindex` via `vercel.json`, and choosable at `/` in the menu
  (`DesignMenu.vue`, mounted once in `App.vue` behind a fixed button at the left; `useDesign.ts`: `short` = v5, `calendar` = v6, offered in da + en). A new page must be in that menu, and
  the standard page (`DataPage`) stays the default on the site and in the phone app. Both open with one
  plain instruction (`useAnswer.ts`); v5 then lists earliest/latest departure under a picture of the road
  (`RoadScene.vue`), v6 shows the week as a calendar. v2–v4 were dropped as confusing and redirect to v5:
  keep these to few marks and full sentences. The list and the calendar both draw `src/next/usePlan.ts`
  (what each day offers from now on, never more than the headline does). `DayLevels.vue` + `useLevels.ts`
  show the water itself (v5 per day; v6 for today, and in `DaySheet.vue` when a block or day is tapped) (curve against the limit, high/low in cm, every 10-minute value measured and
  forecast): the times are calculated, and near the limit people must be able to judge for themselves. `src/next/useCrossings.ts` runs the same `findWindows()`
  over the same curve as the front page's rows, so times must match `/` exactly. Their words live in
  `src/next/messages.ts` (da + en only) so the public bundle doesn't carry them.
- `src/lib/theme.ts` — light/dark/system from the menu. Write dark styles as plain `prefers-color-scheme: dark`
  rules; a chosen theme switches those rules on or off. In code use its `dark`, not `matchMedia`.
- `src/components/` — `StatusHero`/`StickyVerdict` (verdict), `RoadCrossSection` (road sim),
  `WindowsList`, `ReturnBanner`, `DiveDeeper`, `AdminPreviewBar`.
- `src/i18n/locales/*.json` — 7 locales (da, en, de, nl, fr, es, zh). `fallbackLocale: 'en'`.
  **When you add/rename a user-facing key, update `en` (fallback) + `da` (primary) at minimum;
  update all 7 for public-facing strings** so no `{placeholder}` renders raw in another locale.

## Visitor counting (cookieless, first-party)
`api/visit.ts` + `src/lib/analytics.ts` + `20260919000000_visitor_counts.sql`. **Nothing is
visible on the site** — no counter, no widget — and there is no admin dashboard. Read the
numbers by pasting a block from **`supabase/visitor_queries.sql`** into the Supabase SQL editor.
- **Why no consent banner:** consent attaches to *storing or reading information on the device*.
  The beacon stores nothing — no cookie, no localStorage, no sessionStorage. **Don't add any**,
  or the site needs a banner. (The app's *other* localStorage — locale, station selection — is
  user-requested settings, a different matter.)
- **Split knowledge:** `api/visit.ts` sees the IP + UA and hashes them with `VISIT_PEPPER`, which
  is a Vercel env var and deliberately *not* in the database; Postgres sees only that digest,
  salts it with a per-day random value and truncates to 64 bits. Salt + hashes are purged after
  ~48 h (primary trigger is inside `visit_record` on day-rollover, so it needs no pg_cron).
  So a full DB dump can't re-link a hash to a person.
- **Two env vars, set by hand once:** `VISIT_TOKEN` (read it from `visit_ingest_secret` after the
  migration — it's random per-project, not in git) and `VISIT_PEPPER` (any 32+ random chars).
  Without them the endpoint silently no-ops. Set both in Vercel *before* pushing.
- **Egress:** `visit_record` `returns void` (~300 B/pageview, <1 % of the budget). Never make it
  return rows, never SELECT these tables from the browser, and **never add them to
  `supabase_realtime`** — see below for why that matters.
- `api/*.ts` is in **no tsconfig**, so `npm run build` does *not* typecheck it. Check by hand:
  `npx esbuild api/visit.ts --bundle --platform=node --format=esm --outfile=<scratch>/visit.mjs`.
- **Posters:** a printed QR code opens `/?fra=<place>-<kind>` (`cafe-plakat`, `cafe-bord`); the scan is
  counted as referrer `qr-<tag>` and the tag is then removed from the address. A new place needs only a new
  QR code (lowercase letters, digits, hyphens; max 32), no code or migration. Read them with block 13.
- **What is used on `/`:** `recordUse(name)` → `api/visit.ts` (`{ u }`) → `visit_use` →
  `visit_use_daily`: a bare total per day, with no hash, country or language. Each name counts once per
  page load. Names live in `src/lib/uses.ts` (shared with the endpoint; a new one needs no migration).
  Call it only from what a visitor does. Never report a stored setting (which page or theme they have
  chosen): that is reading the device. Read it with block 14 or `npm run visits`. Adding something
  new to count means checking that `public/privatliv.html` still covers it.
- Counting fires from `router.afterEach` (covers first load *and* SPA transitions, and can't fire
  on the store's poll, which doesn't navigate). Only `/` and `/status` count.

## Egress budget (why the read path looks like this)
Supabase free plan = 5 GB egress/mo. The project blew it once (6.29 GB, 97.7% PostgREST) and the cause
was amplification, not traffic: the cron re-upserted all ~144 readings per station every run, each of
those writes fired a Realtime `postgres_changes` event because `station_readings` is in the publication,
and the client refetched the *entire* dataset on every event. ~190k Realtime messages × ~25 KB ≈ 3.8 GB.
Four rules keep it down — all load-bearing:
1. **Ingest writes only new observations** (see below), so Realtime fan-out is proportional to new data.
2. **Nothing subscribes to `station_readings`.** The store subscribes to `safety_rules` only. Don't
   re-add a readings subscription — the 5-min poll is already inside DMI's 10-min publish cadence.
   (The table stays *in* the publication, which is harmless with no subscribers.)
3. **Public reads go through the edge-cached `api/conditions.ts`**, and the poll skips hidden tabs.
4. **Automatic refreshes use the cache; user-initiated ones bypass it** via `refresh({ fresh: true })`
   — pull-to-refresh, the freshness chip, and admin threshold saves. Without the bypass,
   pull-to-refresh would report "checked · nothing new" when the truth is "the cache hasn't rolled
   over yet". Don't make polling bypass the cache; that's what reintroduces traffic-scaled egress.

## Data ingestion (edge function)
`supabase/functions/fetch-dmi-data/index.ts` runs on cron (~10 min). It ingests observations,
tide predictions and **two forecasts** for **each station in its `STATIONS` array**
(Mandø + Ribe Kammersluse), fault-isolated per station (one failing doesn't block the others):
- `source = 'dmi_station'` — DMI's per-station prognosis from www.dmi.dk's internal
  `NinJo2DmiDk/ninjo2dmidk?cmd=odj&stations=<tideId>&datatype=fcst` endpoint (keyless,
  undocumented, 10-min resolution, ~5 days). **The exact series dmi.dk shows** — gauge-calibrated,
  so `tide.ts` uses it as-is (no datum shift). Our numbers must match dmi.dk 1:1; regressions here
  are user-visible (see the /data page footer for provenance/debugging).
  **Geo-block (2026-10-22):** www.dmi.dk started answering this endpoint with `403 Access from your
  location is not allowed` to Supabase's edge IPs — every region, so `x-region` doesn't help — while it
  still works from Denmark. The open-data API has no equivalent series, and falling back to DKSS is
  *worse* than a stale NinJo run (measured 10–26 cm off, under-forecasting Ribe's peak by ~20 cm). So the
  fetch runs from a Danish IP instead: **`scripts/push-forecast.mjs`** (`npm run push-forecast`) fetches NinJo
  and POSTs the raw response to the **`push-forecast`** edge function, which validates it, applies the same
  `SPIKE_CM` shape filter, refuses to overwrite a run that is as new or newer (so it coexists with
  `fetch-dmi-data` if DMI ever unblocks Supabase), and writes with the service-role key — which therefore
  never leaves Supabase. Auth is the `x-ingest-token` header vs the `FORECAST_PUSH_TOKEN` secret (the same
  value sits in the pusher machine's gitignored `.env`). Currently scheduled on Michael's Windows PC as the
  task **`SafeToGo push-forecast`** (every **45 min** — just under the 60-min banner
  threshold, since it is only a fallback; `conhost --headless node …`; log in
  `~/.safe-to-go/push-forecast.log`). Start/stop it with `npm run pusher:on|off|status|now`
  (`scripts/pusher.mjs`; while off, the site shows the banner after an hour). Meant to move to an
  always-on Danish device. If the site shows the
  "forecast is old" banner, check that log first. Dev duplication to keep in sync: `STATIONS` ids and the
  spike filter exist in both `push-forecast` and `fetch-dmi-data`.
  **Stale-forecast banner:** `computeStatus` reports `forecastGeneratedAt`/`forecastStale` (run in use older
  than 60 min); DataPage and StatusHero show an amber banner. Not covered by the ops alert (readings only).
- `source = 'dkss_ws'` — raw DKSS grid model via the open forecastedr API. **Fallback only**: the
  grid cells near the stations dry out at low tide (clamp ≈ −20 cm), so it must never be primary.
`water_level_forecast` carries `station_id` (unique `station_id, source, forecast_at`) and
`generated_at` (model-run time for `dmi_station`, fetch time for DKSS).

Each series has its own write policy, and they deliberately differ:
- **Observations** — diffed against stored timestamps; only genuinely new rows are written (DMI
  republishes the whole 24 h window each run). Compares as epoch ms, because Postgres renders
  timestamptz differently from DMI's ISO strings and string equality would never match. Diffing on
  presence rather than "newer than max" also picks up backfilled gaps. This is the main egress fix —
  see the Egress budget section.
  **Gateway host moved (2026-10-22):** `dmigw.govcloud.dk` lost its DNS record and DMI now serves the
  same paths from `opendataapi.dmi.dk`. The Supabase secrets `DMI_BASE_URL` / `DKSS_BASE_URL` were set to
  `https://opendataapi.dmi.dk/v2/oceanObs` and `/v1/forecastedr` (the code defaults still name the old
  host, so the secrets are what make ingest work — don't unset them).
  **Source fallback:** the open-data gateway (`dmigw.govcloud.dk`, now via the secrets above) is primary; if it fails or returns
  an empty window, the same NinJo endpoint as the prognosis is used with `datatype=obs` (identical
  values once rounded — verified against stored gateway rows 2026-09-07). Every fetch in the station
  is **non-fatal**: observations, tide, both forecasts. Keep it that way — on 2026-09-07 the gateway's
  DNS record vanished for hours and, because the observation fetch used to throw, the prognosis
  (served by www.dmi.dk, which was up) froze along with it. The run result reports `readingsSource`
  (`dmi_gateway` | `ninjo` | null) and `gatewayError` / `readingsError` / `tideError` per station.

**Ops alert — stale readings.** After ingest, `alertOnStaleObservations()` compares each station's
newest *stored* reading against `STALE_ALERT_HOURS` (default 3) and POSTs a Slack-style `{ text }`
payload to `ALERT_WEBHOOK_URL` (unset = off). State in `ops_alert_state` (service-role only) gives one
alert, a reminder every `STALE_ALERT_REPEAT_HOURS` (default 6), and one recovery message — never a
post per cron run. The alert quotes the last ingest error, so a DNS failure vs. a quiet gauge is
visible from the message. Verify wiring with `GET …/fetch-dmi-data?alert_test=1` using the
**service-role** bearer (anon → 403). Limitation: it runs inside the cron, so a dead cron alerts nobody.
- **Both forecasts** — rewritten every run, **on purpose**. "Youngest write wins": a run's youngest
  points are nudged toward the live observation, making them the most accurate value a timestamp ever
  gets. Don't add an age/staleness gate here; two earlier attempts at head-skipping made accuracy
  worse. Glitches are filtered by *shape* (`SPIKE_CM`), not age.
- **Tide predictions** — skipped while the stored table still reaches `TIDE_HORIZON_MS` (7.5 d) ahead,
  so about once a day. DMI's `tidewater` product is a pre-computed harmonic table: every row for
  Aug 2026 carries `created: 2026-03-23`, i.e. generated months ahead and never revised.

Deploy with `npx supabase functions deploy fetch-dmi-data` (this CLI has no `functions invoke`;
trigger by waiting for cron or curling the function URL with the anon key). After a new station is
added, apply the migration + deploy the frontend *before* the edge function starts writing the new
station's rows (see the migration header).

## Domain model — safety thresholds (current)
`safety_rules` (single row, `id = 1`), tuned from `/admin`:
- `safe_max_rising_cm` / `safe_max_falling_cm` — **directional passable limits.** A window
  opens when *falling* water drops below the falling limit and closes when *rising* water
  climbs above the (stricter, lower) rising limit → more cautious while water rises.
  Enforced: `rising ≤ falling ≤ caution`. `passableLimitAt()` in `tide.ts` picks by direction.
- `caution_max_cm` — flood point (road fully under water).
- `crossing_minutes` + `buffer_minutes` — deadline = window end − crossing − buffer
  (last moment it's safe to *start* crossing).
- `min_window_minutes` — windows shorter than this are hidden.
- `wind_adjustment_enabled` — on = DKSS storm-surge forecast; off = plain astronomical tide.
- `safe_max_cm` — **vestigial**, kept nullable for backward-compat; not read/written by current
  code. Safe to drop in a future migration once no old frontend is live.

## Behavior gotchas
- **Admin preview bar** shows only when `auth.isAdmin` and never in demo mode; it appears on
  `HomePage` after auth resolves (async, so it pops in shortly after load). No URL/route for it.
- **End of DMI's forecast:** past ~5 days `levelAt()` silently becomes the tide table (no wind)
  **plus `TIDE_ONLY_OFFSET_CM` (20)**: the table counts from mean sea level, not DVR90, and the gauges averaged 20 cm
  above it over 2026 (Mandø bottoms out near −60, so calibrate on Ribe or on high water). The texts name the 20 cm. It can
  jump by a metre in a storm. `DataPage` marks it: a divider at the first such row, grey instead of
  green/amber bars, tag "tidevand", and window times noted as provisional (`weatherUntil`, `Row.tideOnly`,
  `data.tideOnly.*`). v5/v6 say "foreløbig" for the same thing. Never show a tide-only level as plain forecast.
- **Return banner** (`ReturnBanner` → `status.lastDepartureToday`): filter is on the window's
  **deadline** being today (before next local midnight), not its start — otherwise a late window
  whose deadline slips past midnight shows an after-midnight "return today" time.
- All times display in **Europe/Copenhagen** (`src/lib/format.ts`), regardless of locale.
- Verdict palette CSS vars (`--verdict-*`) in `src/assets/styles.css`; the road sim water reuses
  them (`--water-*-fill`) so it recolors green/amber/red by state.
