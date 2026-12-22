import { dayStart } from '../next/clock.js'
import { sunTimes } from '../next/sun.js'
import { mapForecast, mapPrediction, mapReading, mapRules, type ConditionsBundle } from './rows.js'
import { computeStatus, findWindows } from './tide.js'

/**
 * What the phone widgets show (pure, no I/O). A widget can't run the safety
 * algorithm and is only refreshed when the phone feels like it, so it gets a
 * short script instead: what to say now, and what to say when the clock passes
 * the next opening or last departure. The windows are the ones /next-v5 shows,
 * from the same engine over the same curve.
 */

const MIN = 60_000
const HOUR = 3_600_000
const EDGE_MS = 12 * HOUR
const DAY_COUNT = 6
/** Older numbers than this must not give an answer. */
const MAX_AGE_MS = 90 * MIN
const CURVE_BACK_MS = 3 * HOUR
const CURVE_AHEAD_MS = 21 * HOUR
const CURVE_STEP_MS = 20 * MIN

/**
 * go      = measured under the limit and before the last departure; `time` is that departure
 * due     = the forecast says it has opened, no measurement has confirmed it yet; `time` as for go
 * wait    = can't cross; `time` is the next opening
 * none    = can't cross, and no opening in the forecast
 * unknown = not enough data to say
 */
export type WidgetState = 'go' | 'due' | 'wait' | 'none' | 'unknown'

export interface WidgetStep {
  from: number
  state: WidgetState
  /** Null with 'go' or 'due' when no last departure is in sight. */
  time: number | null
}

export interface WidgetFeed {
  version: 1
  station: string
  generatedAt: number
  /** After this, the numbers are too old and no step may be shown. */
  validUntil: number
  limit: number
  measured: { t: number; cm: number } | null
  steps: WidgetStep[]
  windows: Array<{ start: number; deadline: number | null }>
  /** Today and tomorrow, for drawing the sky. */
  sun: Array<{ rise: number; set: number }>
  curve: Array<{ t: number; cm: number; measured: boolean }>
}

export function widgetFeed(bundle: ConditionsBundle, station: string, now: number): WidgetFeed | null {
  const rows = bundle.stations[station]
  if (!rows || !bundle.rules) return null
  const rules = mapRules(bundle.rules)
  const readings = rows.readings.map(mapReading)
  const status = computeStatus(readings, rows.predictions.map(mapPrediction), rows.forecast.map(mapForecast), rules, now)

  const observed = readings
    .map((r) => ({ t: Date.parse(r.observedAt), cm: r.levelCm }))
    .filter((p) => Number.isFinite(p.t) && Number.isFinite(p.cm))
    .sort((a, b) => a.t - b.t)
  const last = observed[observed.length - 1] ?? null
  const measuredAt = (t: number): number | null => {
    const i = observed.findIndex((p) => p.t >= t)
    if (i < 0 || (i === 0 && observed[0].t !== t)) return null
    const b = observed[i]
    if (b.t === t) return b.cm
    const a = observed[i - 1]
    return a.cm + ((b.cm - a.cm) * (t - a.t)) / (b.t - a.t)
  }
  const levelAt = (t: number): number | null => measuredAt(t) ?? status.levelAt(t)

  // Same start and end as useCrossings: the scan steps from here, so another
  // start would move every time by a few minutes.
  let rangeEnd = dayStart(now)
  const from = rangeEnd - EDGE_MS
  for (let i = 0; i < DAY_COUNT; i++) rangeEnd = dayStart(rangeEnd + 36 * HOUR)
  const to = rangeEnd + EDGE_MS
  const windows = findWindows(levelAt, rules, from, to)
    .filter((w) => w.deadline > w.start && w.start < rangeEnd)
    .map((w) => {
      const openEnded = w.end >= to || levelAt(w.end + 10 * MIN) === null
      return { start: w.start, deadline: openEnded ? null : w.deadline, until: openEnded ? w.end : w.deadline }
    })

  const steps: WidgetStep[] = []
  const wait = (t: number): WidgetStep => {
    const next = windows.find((w) => w.start > t)
    if (next) return { from: t, state: 'wait', time: next.start }
    return { from: t, state: status.levelAt(t + 12 * HOUR) === null ? 'unknown' : 'none', time: null }
  }
  const inside = windows.find((w) => w.start <= now && now <= w.until)
  if (status.currentLevelCm === null) steps.push({ from: now, state: 'unknown', time: null })
  // Only the site's own green, from a fresh measurement, may say go.
  else if (inside && status.state === 'safe' && status.dataFresh) steps.push({ from: now, state: 'go', time: inside.deadline })
  else if (inside && (status.state === 'safe' || status.state === 'approaching'))
    steps.push({ from: now, state: 'due', time: inside.deadline })
  else steps.push(wait(now))

  // Data as old as this at the latest: the measurement, or the forecast run
  // the times come from.
  const forecastAt = status.windAdjustmentEnabled ? (status.forecastGeneratedAt ?? -Infinity) : Infinity
  const validUntil = Math.max(now, Math.min(last?.t ?? -Infinity, forecastAt) + MAX_AGE_MS)

  // Play the clock forward. An opening is never announced as open: the measured
  // water decides that, and this feed can't see it yet.
  for (;;) {
    const step = steps[steps.length - 1]
    if (step.time === null || step.time >= validUntil) break
    if (step.state === 'wait') {
      const opened = windows.find((w) => w.start === step.time)
      steps.push({ from: step.time, state: 'due', time: opened?.deadline ?? null })
    } else steps.push(wait(step.time))
  }

  const curve: WidgetFeed['curve'] = []
  const first = Math.ceil((now - CURVE_BACK_MS) / CURVE_STEP_MS) * CURVE_STEP_MS
  for (let t = first; t <= now + CURVE_AHEAD_MS; t += CURVE_STEP_MS) {
    const cm = levelAt(t)
    if (cm !== null) curve.push({ t, cm: Math.round(cm), measured: measuredAt(t) !== null })
  }

  return {
    version: 1,
    station,
    generatedAt: now,
    validUntil,
    limit: rules.cautionMaxCm,
    measured: last && { t: last.t, cm: Math.round(last.cm) },
    steps,
    windows: windows.filter((w) => w.until > now).map(({ start, deadline }) => ({ start, deadline })).slice(0, 6),
    sun: [0, 24].map((h) => sunTimes(dayStart(now) + (12 + h) * HOUR)),
    curve,
  }
}
