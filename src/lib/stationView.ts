import { dayStart } from '../next/clock.js'
import { mapForecast, mapPrediction, mapReading, mapRules, type ConditionsBundle } from './rows.js'
import { computeStatus, findWindows } from './tide.js'
import type { ForecastPoint, Prediction, Reading, SafetyRules, StatusResult } from './types.js'

/**
 * One station's water and crossing windows, for what the server answers itself:
 * the phone widgets (widget.ts) and the page /tidevand (src/tide-pages/today.ts),
 * and for the text below the front page (src/tide-pages/answer.ts).
 * Pure, no I/O. Same engine over the same curve as the front page and
 * /next-v5, so a time from here is the time shown there.
 */

const MIN = 60_000
const HOUR = 3_600_000
const EDGE_MS = 12 * HOUR
const DAY_COUNT = 6

export interface StationWindow {
  start: number
  /** Null when it is still open where the data ends, so there is no last departure to name. */
  deadline: number | null
  /** The deadline, or where the data ends. */
  until: number
}

export interface StationView {
  rules: SafetyRules
  status: StatusResult
  predictions: Prediction[]
  /** The newest measurement. */
  last: { t: number; cm: number } | null
  measuredAt: (t: number) => number | null
  /** Measured where there is a measurement, otherwise the forecast. */
  levelAt: (t: number) => number | null
  /** From yesterday noon through five days ahead. */
  windows: StationWindow[]
  /** Where DMI's weather forecast ends and the tide table takes over. */
  weatherUntil: number
}

export function stationView(bundle: ConditionsBundle, station: string, now: number): StationView | null {
  const rows = bundle.stations[station]
  if (!rows || !bundle.rules) return null
  return viewFrom(
    rows.readings.map(mapReading),
    rows.predictions.map(mapPrediction),
    rows.forecast.map(mapForecast),
    mapRules(bundle.rules),
    now,
  )
}

/** The same from rows already mapped, as the store holds them. */
export function viewFrom(
  readings: Reading[],
  predictions: Prediction[],
  forecast: ForecastPoint[],
  rules: SafetyRules,
  now: number,
): StationView {
  const status = computeStatus(readings, predictions, forecast, rules, now)

  const observed = readings
    .map((r) => ({ t: Date.parse(r.observedAt), cm: r.levelCm }))
    .filter((p) => Number.isFinite(p.t) && Number.isFinite(p.cm))
    .sort((a, b) => a.t - b.t)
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

  const withWeather = status.forecastSource === 'station' || status.forecastSource === 'dkss'
  const weatherUntil = withWeather
    ? forecast.reduce((m, f) => Math.max(m, Date.parse(f.forecastAt) || -Infinity), -Infinity)
    : -Infinity

  return { rules, status, predictions, last: observed[observed.length - 1] ?? null, measuredAt, levelAt, windows, weatherUntil }
}
