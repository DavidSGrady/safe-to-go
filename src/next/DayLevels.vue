<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId } from 'vue'
import { useI18n } from 'vue-i18n'
import { isApp } from '@/lib/supabase'
import { rememberFrontPageDay } from './frontPageDay'
import { wallTime } from './clock'
import type { Crossings } from './useCrossings'
import type { Level, Levels } from './useLevels'

/**
 * The water itself, for one day: the curve against the limit, with high and
 * low water in cm, and every number behind it. The times above are calculated;
 * this is what lets you judge the close ones yourself.
 */
const props = defineProps<{ model: Crossings; levels: Levels; offset: number; explain?: boolean; departures?: { at: string; cm: string }[]; spans?: { start: number; end: number; unsure: boolean }[] }>()
const { t } = useI18n()
const { limit, now, live, status, weatherUntil, ruleText, stationId, time, signed } = props.model

const data = computed(() => props.levels.byDay.value[props.offset])
const isToday = computed(() => props.offset === 0)
const x = (ms: number): number => ((ms - data.value.day.start) / (data.value.day.end - data.value.day.start)) * 100
const y = (cm: number): number => {
  const { low, high } = props.levels.range.value
  return ((high - cm) / (high - low)) * 100
}
const line = (points: Level[]): string => points.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(2)} ${y(p.v).toFixed(2)}`).join('')

const shape = computed(() => {
  const all = data.value.levels
  if (all.length < 2) return null
  const measured = all.filter((l) => l.measured !== null)
  const lastMeasured = measured.length ? measured[measured.length - 1].t : -Infinity
  const wind = weatherUntil.value
  return {
    area: `${line(all)}V100H${x(all[0].t).toFixed(2)}Z`,
    measured: line(measured),
    forecast: line(all.filter((l) => l.t >= lastMeasured && l.t <= wind)),
    tideOnly: line(all.filter((l) => l.t >= Math.max(lastMeasured, wind))),
  }
})
const clip = useId()

const close = computed(() =>
  data.value.tides
    .filter((tide) => tide.close && tide.t > now.value)
    .map((tide) => t(tide.high ? 'nv.highAt' : 'nv.lowAt', { cm: signed(tide.v), time: time(tide.t) }))
    .join(' '),
)
const hasForecast = computed(() => weatherUntil.value > -Infinity)

/** How the measurement compares with the forecast right now, in words. */
const drift = computed(() => {
  if (!isToday.value || !hasForecast.value || !status.value?.dataFresh) return ''
  const last = [...data.value.levels].reverse().find((l) => l.measured !== null)
  if (!last || last.forecast === null) return ''
  const cm = Math.round(last.measured! - last.forecast)
  if (Math.abs(cm) < 2) return t('nv.driftNone')
  return t(cm > 0 ? 'nv.driftOver' : 'nv.driftUnder', { cm: Math.abs(cm) })
})

const windNote = computed(() => {
  const { start, end } = data.value.day
  const last = data.value.levels[data.value.levels.length - 1]
  if (last && last.t < end - 600_000) return t('nv.endsAt', { time: time(last.t) })
  if (weatherUntil.value >= end) return ''
  return weatherUntil.value > start ? t('nv.noWindFrom', { time: time(weatherUntil.value) }) : t('nv.noWind')
})

// --- Reading the curve with a finger or the mouse ---
const picked = ref<Level | null>(null)
function pick(e: PointerEvent) {
  const box = (e.currentTarget as HTMLElement).getBoundingClientRect()
  const { day, levels } = data.value
  const at = day.start + ((e.clientX - box.left) / box.width) * (day.end - day.start)
  picked.value = levels.reduce<Level | null>((best, l) => (!best || Math.abs(l.t - at) < Math.abs(best.t - at) ? l : best), null)
}
/** A finger lifted is not a finger gone: the reading stays until you tap elsewhere. */
function leave(e: PointerEvent) {
  if (e.pointerType !== 'touch') picked.value = null
}
const chart = ref<HTMLElement | null>(null)
function tapElsewhere(e: PointerEvent) {
  if (picked.value && !chart.value?.contains(e.target as Node)) picked.value = null
}
onMounted(() => document.addEventListener('pointerdown', tapElsewhere))
onBeforeUnmount(() => document.removeEventListener('pointerdown', tapElsewhere))
const readout = computed(() => {
  const p = picked.value
  if (!p) return ''
  return t(p.measured !== null ? 'nv.readMeasured' : 'nv.readForecast', { time: time(p.t), cm: signed(p.v) })
})

// --- Every number ---
const open = ref(false)
const table = ref<HTMLElement | null>(null)
async function toggle() {
  open.value = !open.value
  if (!open.value) return
  await nextTick()
  // Start at now, or at the first departure worth checking: dawn is rarely the question.
  const from = isToday.value ? now.value : data.value.day.start + 6 * 3_600_000
  const i = data.value.levels.findIndex((l) => l.t >= from)
  const row = table.value?.querySelectorAll<HTMLElement>('tbody tr')[Math.max(0, i - 2)]
  if (table.value && row) table.value.scrollTop = row.offsetTop - 30
  table.value?.scrollIntoView({ block: 'nearest' })
}
const cm = (v: number | null): string => (v === null ? '' : signed(v))
const over = (v: number): boolean => Math.round(v) > limit.value
</script>

<template>
  <div v-if="shape" class="levels">
    <p class="visually-hidden">{{ data.tides.map((tide) => t(tide.high ? 'nv.highAt' : 'nv.lowAt', { cm: signed(tide.v), time: time(tide.t) })).join(' ') }}</p>
    <div ref="chart" class="chart" aria-hidden="true" @pointerdown="pick" @pointermove="pick" @pointerleave="leave" @pointercancel="picked = null">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none">
        <defs><clipPath :id="clip"><rect x="0" y="0" width="100" :height="y(limit)" /></clipPath></defs>
        <path class="water" :d="shape.area" />
        <path class="water over" :d="shape.area" :clip-path="`url(#${clip})`" />
        <path class="curve" :d="shape.measured" />
        <path class="curve forecast" :d="shape.forecast" />
        <path class="curve tide-only" :d="shape.tideOnly" />
        <path class="limit" :d="`M0 ${y(limit)}H100`" />
        <path v-if="isToday" class="now" :d="`M${x(now)} ${y(live?.level ?? limit)}V100`" />
        <path v-if="picked" class="now" :d="`M${x(picked.t)} 0V100`" />
      </svg>
      <template v-if="!picked">
        <span
          v-for="tide in data.tides"
          :key="tide.t"
          class="tide"
          :class="{ low: !tide.high }"
          :style="{ left: Math.min(93, Math.max(7, x(tide.t))) + '%', top: y(tide.v) + '%' }"
        >{{ signed(tide.v) }}</span>
      </template>
      <i v-for="s in spans" :key="s.start" class="span" :class="{ unsure: s.unsure }" :style="{ left: x(s.start) + '%', width: x(s.end) - x(s.start) + '%' }"></i>
      <i v-if="isToday && live?.level != null" class="dot" :style="{ left: x(now) + '%', top: y(live.level) + '%' }"></i>
      <span v-if="picked" class="readout" :style="{ left: Math.min(76, Math.max(24, x(picked.t))) + '%' }">{{ readout }}</span>
    </div>
    <div class="hours" :class="{ under: spans?.length }" aria-hidden="true"><span v-for="h in [6, 12, 18]" :key="h" :style="{ left: x(wallTime(data.day.start, h)) + '%' }">{{ String(h).padStart(2, '0') }}</span></div>
    <p v-if="explain" class="note">{{ t('nv.chartNote', { cm: signed(limit) }) }} <template v-if="spans?.length">{{ t('nv.chartGo') }}</template></p>
    <p v-if="departures?.length" class="note">{{ t('nv.atDeparture') }} {{ departures.map((d) => t('nv.atTime', { cm: d.cm, time: d.at })).join(', ') }}.</p>
    <p v-if="close" class="note"><b>{{ t('nv.close') }}</b> {{ close }}</p>
    <p v-if="drift" class="note">{{ drift }}</p>
    <p v-if="windNote" class="note">{{ windNote }}</p>
    <button type="button" class="more" :aria-expanded="open" :aria-label="`${t('nv.allNumbers')}, ${data.day.name}`" @click="toggle">
      {{ t('nv.allNumbers') }}
      <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6l4 4 4-4" /></svg>
    </button>
    <template v-if="open">
      <div ref="table" class="table" tabindex="0" role="region" :aria-label="`${t('nv.allNumbers')}, ${data.day.name}`">
        <table>
          <thead>
            <tr><th scope="col">{{ t('nv.clock') }}</th><th scope="col">{{ t('nv.colMeasured') }}</th><th scope="col">{{ t(hasForecast ? 'nv.colForecast' : 'nv.colTide') }}</th></tr>
          </thead>
          <tbody>
            <tr v-for="l in data.levels.filter((p) => p.t < data.day.end)" :key="l.t" :class="{ over: over(l.v), current: isToday && l.t <= now && now < l.t + 600_000 }">
              <th scope="row">{{ time(l.t) }}</th>
              <td>{{ cm(l.measured) }}</td>
              <td>{{ cm(l.forecast) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="note">{{ t('nv.tableNote', { cm: signed(limit) }) }} {{ ruleText }}</p>
      <RouterLink v-if="!isApp" to="/" @click="rememberFrontPageDay(stationId, offset)">{{ t('nv.allLevels') }}</RouterLink>
    </template>
  </div>
</template>

<style scoped>
.levels {
  --water: #3b8aa0;
  padding-top: 6px;
}
.chart {
  position: relative;
  height: 124px;
  touch-action: pan-y;
  cursor: crosshair;
  user-select: none;
  -webkit-user-select: none;
}
.chart svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.chart path {
  vector-effect: non-scaling-stroke;
}
.water {
  fill: var(--water);
  opacity: 0.22;
}
.water.over {
  fill: var(--no);
  opacity: 0.6;
}
.curve {
  fill: none;
  stroke: var(--water);
  stroke-width: 2.5;
  stroke-linejoin: round;
}
.curve.forecast {
  stroke-dasharray: 5 4;
}
.curve.tide-only {
  stroke-dasharray: 1.5 4;
}
.limit {
  stroke: var(--text-primary);
  stroke-width: 1.5;
}
.now {
  stroke: var(--text-primary);
  stroke-width: 1.5;
}
.dot {
  position: absolute;
  width: 11px;
  height: 11px;
  margin: -5.5px;
  border: 2px solid var(--page);
  border-radius: 50%;
  background: var(--text-primary);
}
.span {
  position: absolute;
  /* Under the water, clear of the numbers in it. */
  bottom: -9px;
  height: 6px;
  border-radius: 3px;
  background: var(--go);
}
.span.unsure {
  border: 1.5px dashed var(--go-ink);
  background: var(--page);
}
.tide,
.readout {
  position: absolute;
  font-size: 0.86rem;
  line-height: 1.2;
  white-space: nowrap;
}
.tide {
  transform: translate(-50%, calc(-100% - 4px));
  font-weight: 600;
  text-shadow: 0 0 3px var(--page), 0 0 3px var(--page), 0 0 3px var(--page);
}
.tide.low {
  transform: translate(-50%, 5px);
}
.readout {
  top: 0;
  transform: translateX(-50%);
  padding: 4px 9px;
  border-radius: 5px;
  background: var(--text-primary);
  color: var(--page);
  font-weight: 600;
}
.hours {
  position: relative;
  height: 1.3rem;
  color: var(--ink-soft);
  font-size: 0.8rem;
}
.hours.under {
  margin-top: 9px;
}
.hours span {
  position: absolute;
  top: 2px;
  transform: translateX(-50%);
}
.note {
  color: var(--ink-soft);
  font-size: 0.92rem;
  line-height: 1.4;
}
.note b {
  color: var(--text-primary);
  font-weight: 600;
}
.more {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 44px;
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  font-size: 0.92rem;
  cursor: pointer;
}
.more svg {
  width: 16px;
  height: 16px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.more[aria-expanded='true'] svg {
  transform: rotate(180deg);
}
.table {
  position: relative;
  max-height: 21rem;
  margin-bottom: 8px;
  overflow-y: auto;
  border-block: 1px solid var(--border);
}
table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.98rem;
}
th,
td {
  padding: 5px 4px 5px 0;
  font-weight: 400;
  text-align: right;
}
th:first-child {
  text-align: left;
}
thead th {
  position: sticky;
  top: 0;
  background: var(--page);
  color: var(--ink-soft);
  font-size: 0.86rem;
}
.over td {
  color: var(--no-ink);
  font-weight: 600;
}
.current {
  background: var(--grid);
}
.levels a {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  color: var(--text-primary);
}
</style>
