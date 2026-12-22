import { computed, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { storeToRefs } from 'pinia'
import { useStatusStore } from '@/stores/status'
import { fmtTime, splitDuration } from '@/lib/format'
import { findWindows } from '@/lib/tide'
import { STATIONS } from '@/lib/stations'
import type { SafeWindow } from '@/lib/types'
import { dayStart } from './clock'
import { sunTimes } from './sun'

/**
 * Shared model behind the /next-v* proposals: every crossing window from
 * midnight today through five days ahead, from the same engine and the same
 * curve (measured first, then forecast) as the rows on the front page, so a
 * time shown here is the time shown there.
 */

const DAY_COUNT = 6
/** How far past the first and last day the windows and curves reach. */
const EDGE_MS = 12 * 3_600_000
const STATION_KEY = 'next.station'

export interface Day {
  offset: number
  start: number
  end: number
  rise: number
  set: number
  /** "I dag", "I morgen", "Torsdag" */
  name: string
  /** "24. dec." */
  date: string
}

/** A crossing window, plus what a planner needs to know about it. */
export interface Crossing extends SafeWindow {
  /** Reaches past DMI's weather forecast: the tide table alone, without wind. */
  tideOnly: boolean
  /** Still open where the data ends, so there is no last departure to name. */
  openEnded: boolean
}

/**
 * go      = inside a window, before the calculated last departure
 * late    = still under the limit, but no longer time to cross
 * soon    = falling and about to open; the live reading decides, not the clock
 * wait    = under the limit, but not in a window that is long enough
 * flooded = over the limit
 */
type Phase = 'go' | 'late' | 'soon' | 'wait' | 'flooded' | 'unknown'

interface Moment {
  t: number
  level: number | null
  phase: Phase
  /** Set when phase is 'go': the window and its last departure. */
  window: Crossing | null
  /** The next window that opens after this moment. With 'soon' it may already be due. */
  next: Crossing | null
}

function readStation(fallback: string): string {
  try {
    const saved = localStorage.getItem(STATION_KEY)
    if (saved && STATIONS.some((s) => s.id === saved)) return saved
  } catch {
    // Storage unavailable: use the site's own choice.
  }
  return fallback
}

export function useCrossings() {
  const { t, locale } = useI18n()
  const store = useStatusStore()
  const { statusByStation, readingsByStation, forecastByStation, rules, loading, now, primaryStationId } =
    storeToRefs(store)
  onMounted(() => store.start())

  const stationId = ref(readStation(primaryStationId.value))
  watch(stationId, (v) => {
    try {
      localStorage.setItem(STATION_KEY, v)
    } catch {
      // The choice then holds for this visit only.
    }
  })

  const status = computed(() => statusByStation.value[stationId.value] ?? null)
  /** The rule behind every time shown, in words. */
  const ruleText = computed(() => {
    const r = rules.value
    if (!r) return ''
    return t('nv.rule', {
      open: signed(r.cautionMaxCm - r.fallMarginCm),
      close: signed(r.cautionMaxCm - r.floodMarginCm),
      minutes: r.crossingMinutes + r.bufferMinutes,
    })
  })
  const limit = computed(() => rules.value?.cautionMaxCm ?? 50)

  const observed = computed(() =>
    (readingsByStation.value[stationId.value] ?? [])
      .map((r) => ({ t: Date.parse(r.observedAt), v: r.levelCm }))
      .filter((p) => Number.isFinite(p.t) && Number.isFinite(p.v))
      .sort((a, b) => a.t - b.t),
  )
  function observedAt(ms: number): number | null {
    const pts = observed.value
    if (pts.length === 0 || ms < pts[0].t || ms > pts[pts.length - 1].t) return null
    const i = pts.findIndex((p) => p.t >= ms)
    if (i === 0 || pts[i].t === ms) return pts[i].v
    const a = pts[i - 1]
    const b = pts[i]
    return a.v + ((b.v - a.v) * (ms - a.t)) / (b.t - a.t)
  }
  /**
   * DMI's forecast alone, for holding against a measurement. Before the stored
   * forecast begins the engine falls back to the tide table, which only shows
   * how windy it was: left out.
   */
  function forecastAt(ms: number): number | null {
    return ms < weatherFrom.value ? null : (status.value?.levelAt(ms) ?? null)
  }
  /** Measured where we have a measurement, otherwise the forecast. */
  const levelAt = (ms: number): number | null => observedAt(ms) ?? status.value?.levelAt(ms) ?? null

  const todayStart = computed(() => dayStart(now.value))
  const days = computed<Day[]>(() => {
    const out: Day[] = []
    let start = todayStart.value
    for (let offset = 0; offset < DAY_COUNT; offset++) {
      // Noon-ish tomorrow, whether today has 23, 24 or 25 hours.
      const end = dayStart(start + 36 * 3_600_000)
      const mid = (start + end) / 2
      out.push({ offset, start, end, ...sunTimes(mid), name: dayName(mid), date: fmtDate(mid) })
      start = end
    }
    return out
  })
  const rangeEnd = computed(() => days.value[DAY_COUNT - 1].end)

  const weatherFrom = computed(() => {
    const source = status.value?.forecastSource
    if (source !== 'station' && source !== 'dkss') return -Infinity
    return (forecastByStation.value[stationId.value] ?? []).reduce(
      (m, f) => Math.min(m, Date.parse(f.forecastAt) || Infinity),
      Infinity,
    )
  })
  /** Where DMI's weather forecast stops and the plain tide table takes over. */
  const weatherUntil = computed(() => {
    const source = status.value?.forecastSource
    if (source !== 'station' && source !== 'dkss') return -Infinity
    return (forecastByStation.value[stationId.value] ?? []).reduce(
      (m, f) => Math.max(m, Date.parse(f.forecastAt) || -Infinity),
      -Infinity,
    )
  })

  const crossings = computed<Crossing[]>(() => {
    const r = rules.value
    if (!r || !status.value) return []
    // Half a day either side: a window across midnight gets its real deadline,
    // and one that opened yesterday evening its real start.
    const from = todayStart.value - EDGE_MS
    const to = rangeEnd.value + EDGE_MS
    return findWindows(levelAt, r, from, to)
      .filter((w) => w.deadline > w.start && w.end > from && w.start < rangeEnd.value)
      .map((w) => ({
        ...w,
        openEnded: w.end >= to || levelAt(w.end + 10 * 60_000) === null,
      }))
      .map((w) => ({ ...w, tideOnly: (w.openEnded ? w.start : w.deadline) > weatherUntil.value }))
  })

  function momentAt(ms: number, liveLevel?: number | null): Moment {
    const level = liveLevel !== undefined ? liveLevel : levelAt(ms)
    const next = crossings.value.find((w) => w.start > ms) ?? null
    if (level === null) return { t: ms, level, phase: 'unknown', window: null, next }
    const inside = crossings.value.find((w) => w.start <= ms && ms < w.end) ?? null
    let phase: Phase
    // Judged on the rounded number people see, so colour and number agree.
    if (Math.round(level) > limit.value) phase = 'flooded'
    else if (inside) phase = ms <= inside.deadline ? 'go' : 'late'
    else phase = 'wait'
    return { t: ms, level, phase, window: phase === 'go' ? inside : null, next }
  }

  /** Right now, from the live measurement. Never more optimistic than the site's own verdict. */
  const live = computed<Moment | null>(() => {
    const s = status.value
    if (!s) return null
    const m = momentAt(now.value, s.currentLevelCm)
    if (m.phase === 'go' && s.state !== 'safe') return { ...m, phase: 'wait', window: null }
    // The forecast may already count the window as open while the measured water
    // is still over the limit. If it's falling, that window is next: it opens a
    // little late. If it's rising, the window is gone.
    const due = crossings.value.find((w) => w.start <= now.value && now.value <= w.deadline)
    if (m.phase !== 'go' && (s.state === 'approaching' || (due && m.phase === 'flooded' && s.rising === false)))
      return { ...m, phase: 'soon', next: due ?? m.next }
    return m
  })

  // --- Words for times ---
  function dayName(ms: number): string {
    const diff = Math.round((dayStart(ms) - dayStart(now.value)) / 86_400_000)
    if (diff === 0) return t('common.today')
    if (diff === 1) return t('common.tomorrow')
    const name = new Intl.DateTimeFormat(locale.value, { weekday: 'long', timeZone: 'Europe/Copenhagen' }).format(ms)
    return name.charAt(0).toLocaleUpperCase(locale.value) + name.slice(1)
  }
  function fmtDate(ms: number): string {
    return new Intl.DateTimeFormat(locale.value, {
      day: 'numeric',
      month: 'short',
      timeZone: 'Europe/Copenhagen',
    }).format(ms)
  }
  /** The same name inside a sentence: Danish writes its days in lower case, English doesn't. */
  function dayLabel(ms: number): string {
    const name = dayName(ms)
    const relative = name === t('common.today') || name === t('common.tomorrow')
    return relative || !/^(en|de)/.test(locale.value) ? name.toLocaleLowerCase(locale.value) : name
  }
  const time = (ms: number): string => fmtTime(ms, locale.value)
  function duration(ms: number): string {
    const { hours, minutes } = splitDuration(ms)
    if (hours >= 48) return t('nv.d', { days: Math.round(hours / 24) })
    if (hours > 0 && minutes === 0) return t('nv.h', { hours })
    return hours > 0 ? t('nv.hm', { hours, minutes }) : t('nv.m', { minutes })
  }
  function signed(cm: number): string {
    const v = Math.round(cm)
    return v > 0 ? `+${v}` : v < 0 ? `−${-v}` : '0'
  }

  return {
    store, loading, now, stationId, status, limit, ruleText, levelAt, observedAt, forecastAt, days, rangeEnd, weatherUntil,
    crossings, live, dayName, dayLabel, time, duration, signed,
  }
}

export type Crossings = ReturnType<typeof useCrossings>
