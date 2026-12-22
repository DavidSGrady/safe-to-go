import { computed } from 'vue'
import type { Crossings, Day } from './useCrossings'

const STEP_MS = 10 * 60_000
const AROUND = 15
/** Where the data stops, an hour on that side has to do. */
const AT_EDGE = 6
/** Within this many cm of the limit, a tide deserves a second look by a person. */
const CLOSE_CM = 10

export interface Level {
  t: number
  /** What the page goes by: measured where there is a measurement, otherwise the forecast. */
  v: number
  measured: number | null
  /** Null for the past when only the tide table covers it: not a fair comparison. */
  forecast: number | null
}

export interface Tide {
  t: number
  v: number
  high: boolean
  close: boolean
}

/** The levels themselves, every ten minutes, so the calculated times can be checked. */
export function useLevels(model: Crossings) {
  const { days, limit, levelAt, observedAt, forecastAt } = model

  function levelsOf(day: Day): Level[] {
    const out: Level[] = []
    for (let t = day.start; t <= day.end; t += STEP_MS) {
      const v = levelAt(t)
      if (v !== null) out.push({ t, v, measured: observedAt(t), forecast: forecastAt(t) })
    }
    return out
  }

  /** High and low waters: higher or lower than everything two and a half hours either side. */
  function tidesOf(day: Day): Tide[] {
    const out: Tide[] = []
    for (let t = day.start; t < day.end; t += STEP_MS) {
      const v = levelAt(t)
      if (v === null) continue
      let high = true
      let low = true
      for (let i = 1; i <= AROUND && (high || low); i++) {
        const before = levelAt(t - i * STEP_MS)
        const after = levelAt(t + i * STEP_MS)
        if ((before === null || after === null) && i <= AT_EDGE) high = low = false
        // On a flat top the first point counts.
        if (before !== null && before >= v) high = false
        if (before !== null && before <= v) low = false
        if (after !== null && after > v) high = false
        if (after !== null && after < v) low = false
      }
      if (high || low) out.push({ t, v, high, close: Math.abs(Math.round(v) - limit.value) <= CLOSE_CM })
    }
    return out
  }

  const byDay = computed(() => days.value.map((day) => ({ day, levels: levelsOf(day), tides: tidesOf(day) })))
  /** One scale for the whole week, so the days can be compared by eye. The margins hold the numbers. */
  const range = computed(() => {
    const all = byDay.value.flatMap((d) => d.levels.map((l) => l.v)).concat(limit.value)
    return { low: Math.min(...all) - 62, high: Math.max(...all) + 40 }
  })
  return { byDay, range }
}

export type Levels = ReturnType<typeof useLevels>
