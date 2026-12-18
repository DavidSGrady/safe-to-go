<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { fmtTime, localTimeMs, startOfNextLocalDay } from '@/lib/format'
import { findWindows } from '@/lib/tide'
import type { ForecastPoint, Reading, SafeWindow, SafetyRules, StatusResult } from '@/lib/types'

// Prototype "Week" view: one row per day, a 24-hour strip with the windows
// painted on it and their times spelled out underneath. Same window engine
// and observed-first curve as the Day view, so the two can never disagree.
const props = defineProps<{
  status: StatusResult
  rules: SafetyRules
  readings: Reading[]
  forecast: ForecastPoint[]
  now: number
}>()
const emit = defineEmits<{ 'open-day': [number] }>()

const { t, locale } = useI18n()

const DAY_MS = 24 * 60 * 60_000
const OFFSETS = [0, 1, 2, 3, 4, 5, 6]

const observed = computed(() =>
  props.readings
    .map((r) => ({ t: Date.parse(r.observedAt), v: r.levelCm }))
    .filter((p) => Number.isFinite(p.t) && Number.isFinite(p.v))
    .sort((a, b) => a.t - b.t),
)
function sampleObserved(t: number): number | null {
  const pts = observed.value
  if (pts.length === 0 || t < pts[0].t || t > pts[pts.length - 1].t) return null
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i]
    const b = pts[i + 1]
    if (t >= a.t && t <= b.t) return a.v + (b.v - a.v) * (b.t === a.t ? 0 : (t - a.t) / (b.t - a.t))
  }
  return pts[pts.length - 1].v
}

// End of the weather-inclusive forecast; past it the curve is the plain tide table.
const weatherUntil = computed(() => {
  if (props.status.forecastSource !== 'station' && props.status.forecastSource !== 'dkss') return Infinity
  let to = -Infinity
  for (const p of props.forecast) {
    const ts = Date.parse(p.forecastAt)
    if (Number.isFinite(ts) && ts > to) to = ts
  }
  return to
})

function dayLabel(offset: number, ms: number): string {
  const date = new Intl.DateTimeFormat(locale.value, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'Europe/Copenhagen',
  }).format(ms)
  if (offset === 0) return `${t('common.today')} · ${date}`
  if (offset === 1) return `${t('common.tomorrow')} · ${date}`
  return date
}

interface DayRow {
  offset: number
  label: string
  start: number
  segments: Array<{ kind: 'safe' | 'caution'; left: number; width: number }>
  windows: Array<{ key: number; range: string; deadline: string; lowest: number; past: boolean }>
  nowPct: number | null
  tideOnly: 'none' | 'part' | 'all'
}

const days = computed<DayRow[]>(() => {
  const levelFn = (t: number) => sampleObserved(t) ?? props.status.levelAt(t)
  return OFFSETS.map((offset) => {
    const anchor = props.now + offset * DAY_MS
    const start = localTimeMs(anchor, 0)
    const end = startOfNextLocalDay(anchor)
    const span = end - start
    const ws: SafeWindow[] = findWindows(levelFn, props.rules, start, end + 8 * 60 * 60_000).filter(
      (w) => w.end > start && w.start < end,
    )
    const pct = (ms: number) => ((Math.min(Math.max(ms, start), end) - start) / span) * 100
    const segments: DayRow['segments'] = []
    for (const w of ws) {
      const greenEnd = Math.min(w.deadline, w.end)
      if (greenEnd > w.start) segments.push({ kind: 'safe', left: pct(w.start), width: pct(greenEnd) - pct(w.start) })
      if (w.end > greenEnd) segments.push({ kind: 'caution', left: pct(greenEnd), width: pct(w.end) - pct(greenEnd) })
    }
    const fmt = (ms: number) => fmtTime(ms, locale.value)
    return {
      offset,
      label: dayLabel(offset, anchor),
      start,
      segments: segments.filter((s) => s.width > 0),
      windows: ws
        // List a window on the day it opens; one spanning midnight is still
        // painted on the next day's strip. Exception: today also lists a
        // window from last night that is still open now.
        .filter((w) => w.start >= start || (offset === 0 && w.end > props.now))
        .map((w) => ({
          key: w.start,
          range: `${fmt(w.start)}–${fmt(w.end)}`,
          deadline: fmt(w.deadline),
          lowest: Math.round(w.minLevelCm),
          past: w.end <= props.now,
        })),
      nowPct: offset === 0 ? pct(props.now) : null,
      tideOnly: weatherUntil.value >= end ? 'none' : weatherUntil.value <= start ? 'all' : 'part',
    }
  })
})

const signed = (v: number) => `${v > 0 ? '+' : ''}${v}`
</script>

<template>
  <div class="week-view">
    <h2 class="week-title">{{ t('next.week.title') }}</h2>
    <p class="week-intro secondary">{{ t('next.week.intro', { road: rules.cautionMaxCm }) }}</p>

    <ol class="days">
      <li v-for="d in days" :key="d.offset">
        <button type="button" class="day" @click="emit('open-day', d.offset)">
          <span class="day-head">
            <span class="day-label">{{ d.label }}</span>
            <span v-if="d.tideOnly !== 'none'" class="tide-only">{{ t('next.week.tideOnly') }}</span>
            <span class="chev" aria-hidden="true">›</span>
          </span>

          <span class="strip" aria-hidden="true">
            <span
              v-for="(s, i) in d.segments"
              :key="i"
              class="seg"
              :class="'is-' + s.kind"
              :style="{ left: s.left + '%', width: s.width + '%' }"
            ></span>
            <span v-for="h in [25, 50, 75]" :key="h" class="tick" :style="{ left: h + '%' }"></span>
            <span v-if="d.nowPct !== null" class="now" :style="{ left: d.nowPct + '%' }"></span>
          </span>
          <span class="hours mono" aria-hidden="true">
            <span>00</span><span>06</span><span>12</span><span>18</span><span>24</span>
          </span>

          <span v-if="d.windows.length === 0" class="none">{{ t('next.week.noWindows') }}</span>
          <span v-else class="wins">
            <span v-for="w in d.windows" :key="w.key" class="win" :class="{ past: w.past }">
              <span class="win-range mono">{{ w.range }}</span>
              <span class="win-meta">
                {{ t('next.week.lastDep', { time: w.deadline }) }} ·
                {{ t('next.week.lowest', { cm: signed(w.lowest) }) }}
              </span>
            </span>
          </span>
        </button>
      </li>
    </ol>
  </div>
</template>

<style scoped>
.week-title {
  font-size: 1.15rem;
  margin: 4px 0 2px;
}
.week-intro {
  font-size: 0.85rem;
  margin: 0 0 12px;
}
.days {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 8px;
}
.day {
  display: block;
  width: 100%;
  text-align: left;
  font: inherit;
  color: inherit;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 14px;
  padding: 10px 12px 12px;
  cursor: pointer;
}
.day:active {
  background: var(--grid);
}
.day-head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
}
.day-label {
  font-weight: 600;
  font-size: 0.95rem;
}
.tide-only {
  font-size: 0.7rem;
  color: var(--text-muted);
  border: 1px dashed var(--border-strong);
  border-radius: 999px;
  padding: 0 7px;
}
.chev {
  margin-left: auto;
  color: var(--text-muted);
  font-size: 1.2rem;
  line-height: 1;
}
.strip {
  position: relative;
  display: block;
  height: 14px;
  border-radius: 7px;
  background: var(--grid);
  overflow: hidden;
}
.seg {
  position: absolute;
  top: 0;
  bottom: 0;
}
.seg.is-safe {
  background: var(--verdict-safe-accent);
}
.seg.is-caution {
  background: var(--verdict-caution-accent);
}
.tick {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 1px;
  background: var(--surface);
  opacity: 0.7;
}
.now {
  position: absolute;
  top: -2px;
  bottom: -2px;
  width: 2px;
  margin-left: -1px;
  background: var(--text-primary);
}
.hours {
  display: flex;
  justify-content: space-between;
  font-size: 0.65rem;
  color: var(--text-muted);
  margin: 2px 0 6px;
}
.none {
  font-size: 0.85rem;
  color: var(--text-muted);
}
.wins {
  display: grid;
  gap: 2px;
}
.win {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0 10px;
  font-size: 0.85rem;
}
.win.past {
  opacity: 0.5;
}
.win-range {
  font-weight: 600;
  color: var(--verdict-safe-fg);
}
.win-meta {
  color: var(--text-secondary);
}
</style>
