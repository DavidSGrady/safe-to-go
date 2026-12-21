<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { EDGE_MS, useCrossings, type Day } from '@/next/useCrossings'
import { wallTime } from '@/next/clock'
import NextBar from '@/next/NextBar.vue'
import NextNotes from '@/next/NextNotes.vue'
import NextFoot from '@/next/NextFoot.vue'
import '@/next/messages'
import '@/next/next.css'

// Proposal /next-v3, "Tidevandet": the water itself is the control. The six
// days are one long tide you drag past a fixed needle; everything above it
// answers for the moment under the needle. The scrolling is the browser's own,
// so it glides and stops the way the rest of the phone does.

const { t, locale } = useI18n()
const model = useCrossings()
const { status, live, days, crossings, limit, levelAt, now, rangeEnd, todayStart, momentAt, stationId, weatherUntil } = model
const { time, duration, signed, dayName } = model

const MIN = 60_000
const HOUR = 60 * MIN
const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

// --- Geometry ---
const scroller = ref<HTMLElement | null>(null)
const size = ref({ w: 390, h: 360 })
/** Pixels per hour: about ten hours on a phone, a day and a half on a wide screen. */
const pxh = computed(() => (size.value.w < 700 ? 38 : 46))
/** Where the needle stands. Left of the middle: what comes next matters more than what was. */
const needle = computed(() => Math.round(size.value.w * (size.value.w < 700 ? 0.36 : 0.4)))
const trackW = computed(() => ((rangeEnd.value - todayStart.value) / HOUR) * pxh.value)
const x = (ms: number): number => ((ms - todayStart.value) / HOUR) * pxh.value

let ro: ResizeObserver | null = null
onMounted(() => {
  ro = new ResizeObserver(() => {
    const el = scroller.value
    if (!el) return
    size.value = { w: el.clientWidth, h: el.clientHeight }
    void nextTick(place)
  })
  watch(
    scroller,
    (el) => {
      ro?.disconnect()
      if (el) ro?.observe(el)
    },
    { immediate: true },
  )
})
onBeforeUnmount(() => ro?.disconnect())

// --- The moment under the needle. null = following the clock. ---
const picked = ref<number | null>(null)
const at = computed(() => picked.value ?? now.value)
const moment = computed(() => (picked.value === null ? live.value : momentAt(picked.value)))

/** Scroll position for the moment we show. Our own scrolls are told apart from the finger's by this value. */
let own = -1
function place(): void {
  const el = scroller.value
  if (!el) return
  own = Math.round(x(at.value))
  el.scrollLeft = own
}
watch([now, stationId, pxh], () => void nextTick(() => picked.value === null && !dragFrom && place()))
// Midnight moves the start of the track; the needle must stay on the same moment.
watch(todayStart, () => {
  if (picked.value !== null && picked.value < todayStart.value) picked.value = null
  void nextTick(place)
})

// A moment someone looked up must not be what greets them later: back to now
// after five quiet minutes, or when the phone comes out of the pocket.
const IDLE_MS = 5 * MIN
let touchedAt = Date.now()
watch(picked, () => (touchedAt = Date.now()))
watch(now, () => {
  if (picked.value !== null && Date.now() - touchedAt > IDLE_MS) glideTo(null)
})
let hiddenAt = 0
function onVisibility(): void {
  if (document.visibilityState === 'hidden') hiddenAt = Date.now()
  else if (picked.value !== null && Date.now() - hiddenAt > 2 * MIN) {
    stopGlide()
    picked.value = null
    void nextTick(place)
  }
}
onMounted(() => document.addEventListener('visibilitychange', onVisibility))
onBeforeUnmount(() => document.removeEventListener('visibilitychange', onVisibility))

let lastGo: boolean | null = null
function onScroll(): void {
  const el = scroller.value
  if (!el || gliding) return
  if (Math.abs(el.scrollLeft - own) < 1.5) return
  own = -1
  setFromScroll(el.scrollLeft)
}
function setFromScroll(left: number): void {
  const ms = todayStart.value + (left / pxh.value) * HOUR
  // Close to now is now: easy to come back to by hand.
  picked.value = Math.abs(ms - now.value) < 4 * MIN ? null : Math.min(rangeEnd.value - MIN, Math.max(todayStart.value, ms))
  const go = moment.value?.phase === 'go'
  if (lastGo !== null && go !== lastGo) navigator.vibrate?.(10)
  lastGo = go
}

// --- Gliding to a moment (buttons, keys, days). ---
let gliding = false
let raf = 0
function glideTo(ms: number | null): void {
  const el = scroller.value
  if (!el) return
  cancelAnimationFrame(raf)
  const target = ms === null ? now.value : Math.min(rangeEnd.value - MIN, Math.max(todayStart.value, ms))
  const from = el.scrollLeft
  const to = x(target)
  const finish = () => {
    gliding = false
    picked.value = ms === null ? null : target
    void nextTick(place)
  }
  const dur = Math.min(650, 220 + Math.abs(to - from) * 0.25)
  if (reduceMotion || Math.abs(to - from) < 2) return finish()
  gliding = true
  const t0 = performance.now()
  const step = (now_: number) => {
    const p = Math.min(1, Math.max(0, (now_ - t0) / dur))
    const left = from + (to - from) * (1 - (1 - p) ** 3)
    el.scrollLeft = left
    picked.value = todayStart.value + (left / pxh.value) * HOUR
    if (p < 1) raf = requestAnimationFrame(step)
    else finish()
  }
  raf = requestAnimationFrame(step)
}
function stopGlide(): void {
  if (!gliding) return
  cancelAnimationFrame(raf)
  gliding = false
}
onBeforeUnmount(() => cancelAnimationFrame(raf))

// --- The stops the two arrow buttons move between: every "from" and "latest". ---
const stops = computed(() =>
  crossings.value
    .flatMap((w) => [
      { t: w.start, kind: 'from' as const, about: w.tideOnly },
      ...(w.openEnded ? [] : [{ t: w.deadline, kind: 'latest' as const, about: w.tideOnly }]),
    ])
    .filter((s) => s.t >= todayStart.value && s.t < rangeEnd.value),
)
const nextStop = computed(() => stops.value.find((s) => s.t > at.value + 30_000) ?? null)
const prevStop = computed(() => [...stops.value].reverse().find((s) => s.t < at.value - 30_000) ?? null)
const stopText = (s: { t: number; kind: 'from' | 'latest'; about: boolean } | null): { kind: string; time: string } | null =>
  s && { kind: t(s.kind === 'from' ? 'nv.from' : 'nv.latest'), time: (s.about ? t('nv.about') + ' ' : '') + time(s.t) }

function onKey(e: KeyboardEvent): void {
  if (e.altKey || e.ctrlKey || e.metaKey || (e.target as HTMLElement).closest('select, input')) return
  const step = (e.shiftKey ? 60 : 10) * MIN
  if (e.key === 'ArrowRight') glideTo(at.value + step)
  else if (e.key === 'ArrowLeft') glideTo(at.value - step)
  else if (e.key === 'Home') glideTo(null)
  else return
  e.preventDefault()
}
onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))

// --- Mouse: drag the water, or click a moment to bring it to the needle. ---
let dragFrom: { x: number; left: number; moved: boolean } | null = null
const grabbing = ref(false)
function onDown(e: PointerEvent): void {
  stopGlide()
  own = -1
  if (e.pointerType !== 'mouse' || e.button !== 0 || !scroller.value) return
  dragFrom = { x: e.clientX, left: scroller.value.scrollLeft, moved: false }
  scroller.value.setPointerCapture(e.pointerId)
}
function onMove(e: PointerEvent): void {
  if (!dragFrom || !scroller.value) return
  const dx = e.clientX - dragFrom.x
  if (Math.abs(dx) > 3) dragFrom.moved = grabbing.value = true
  if (dragFrom.moved) scroller.value.scrollLeft = dragFrom.left - dx
}
function onUp(e: PointerEvent): void {
  const d = dragFrom
  dragFrom = null
  grabbing.value = false
  if (!d || d.moved || !scroller.value || e.type !== 'pointerup') return
  const inEl = e.clientX - scroller.value.getBoundingClientRect().left
  glideTo(todayStart.value + ((d.left + inEl - needle.value) / pxh.value) * HOUR)
}
// --- Drawing ---
const samples = computed(() => {
  const out: { t: number; v: number }[] = []
  for (let ms = todayStart.value - EDGE_MS; ms <= rangeEnd.value + EDGE_MS; ms += 10 * MIN) {
    const v = levelAt(ms)
    if (v !== null) out.push({ t: ms, v })
  }
  return out
})
const scale = computed(() => {
  const vs = samples.value.map((s) => s.v).concat(limit.value)
  return { lo: Math.min(...vs), hi: Math.max(...vs) }
})
/** Room above for the day names and below so the lowest water still has depth. */
const y = (v: number): number => {
  const { lo, hi } = scale.value
  const top = 62
  const bottom = size.value.h - Math.max(46, size.value.h * 0.16)
  return bottom - ((v - lo) / (hi - lo || 1)) * (bottom - top)
}
/** Eased through the midpoints: DMI's whole centimetres otherwise show as steps. */
const surface = computed(() => {
  const p = samples.value.map((s) => [x(s.t), y(s.v)])
  if (p.length < 3) return ''
  let d = `M${p[0][0].toFixed(1)} ${p[0][1].toFixed(1)}`
  for (let i = 1; i < p.length - 1; i++) {
    const [a, b] = [p[i], p[i + 1]]
    d += `Q${a[0].toFixed(1)} ${a[1].toFixed(1)} ${((a[0] + b[0]) / 2).toFixed(1)} ${((a[1] + b[1]) / 2).toFixed(1)}`
  }
  return d
})
const water = computed(() => {
  const s = samples.value
  if (!s.length) return ''
  return `${surface.value}L${x(s[s.length - 1].t)} ${size.value.h}L${x(s[0].t)} ${size.value.h}Z`
})
const roadY = computed(() => y(limit.value))
const road = computed(() =>
  crossings.value.flatMap((w) => {
    return [
      { key: `g${w.start}`, kind: 'go', dim: w.tideOnly, x1: x(w.start), x2: x(w.deadline) },
      { key: `l${w.start}`, kind: 'late', dim: w.tideOnly, x1: x(w.deadline), x2: x(w.end) },
    ]
  }),
)
const hours = computed(() => {
  const out: { x: number; label: string }[] = []
  for (const d of days.value) for (let h = 3; h < 24; h += 3) out.push({ x: x(wallTime(d.start, h)), label: String(h).padStart(2, '0') })
  return out
})
const nights = computed(() =>
  days.value.flatMap((d) => [
    { key: `a${d.offset}`, x: x(d.start), w: x(d.rise) - x(d.start) },
    { key: `b${d.offset}`, x: x(d.set), w: x(d.end) - x(d.set) },
  ]),
)
const needleLevel = computed(() => moment.value?.level ?? null)

// --- The words above ---
const answer = computed(() => {
  const m = moment.value
  if (!m) return null
  const clock = time(m.t)
  const isNow = picked.value === null
  const when = isNow ? t('nv.now') : dayName(m.t)
  // A moment behind us only has a level. "Can cross" would be read as now.
  if (!isNow && m.t < now.value)
    return { head: `${when} ${clock}`, line: m.level === null ? '–' : `${signed(m.level)} cm`, note: t('nv.limit', { cm: limit.value }), when, clock }
  const phase = t('nv.' + m.phase)
  const head = isNow ? phase : `${when} ${clock}: ${phase.toLocaleLowerCase()}`
  if (m.phase === 'unknown') return { head, line: '–', note: '', when, clock }
  if (m.window?.openEnded) return { head, line: t('nv.go'), note: t('nv.noEnd'), when, clock }
  if (m.phase === 'soon' && m.next && m.next.start <= m.t)
    return { head: t('nv.now'), line: phase, note: t('verdict.approachingSoon'), when, clock }
  const w = m.window ?? m.next
  if (!w) return { head, line: t('nv.noWindow'), note: '', when, clock }
  const target = m.window ? w.deadline : w.start
  const far = dayName(target) !== dayName(m.t)
  return {
    head,
    line: [t(m.window ? 'nv.latest' : 'nv.from'), far ? dayName(target).toLocaleLowerCase() : '', w.tideOnly ? t('nv.about') : '', time(target)]
      .filter(Boolean)
      .join(' '),
    note: w.tideOnly
      ? t('nv.aboutNote')
      : isNow
        ? t(m.window ? 'nv.board.latestIn' : 'nv.board.fromIn', { duration: duration(target - m.t) })
        : t(m.window ? 'nv.latestSub' : 'nv.limit', { cm: limit.value }),
    when,
    clock,
  }
})
/** Full verdict colour belongs to "now" and what's ahead, never to a moment that has passed. */
const flagTone = computed(() => (picked.value !== null && picked.value < now.value ? 'unknown' : (moment.value?.tone ?? 'unknown')))
const measured = computed(() => {
  const last = status.value?.lastObservedAt ?? null
  return last !== null && at.value <= last + 20 * MIN && (picked.value !== null || !!status.value?.dataFresh)
})
const currentDay = computed(() => days.value.find((d) => at.value >= d.start && at.value < d.end)?.offset ?? 0)

/** A day tapped in the week strip: today is now, other days open at noon, so they compare like for like. */
const goDay = (d: Day): void => glideTo(d.offset === 0 ? null : wallTime(d.start, 12))
/** The day's window in daylight, for the wide layout. */
function dayText(d: Day): string {
  const w = crossings.value.find((c) => c.start < d.set && c.deadline > d.rise && c.end > d.start && c.start < d.end)
  if (!w) return '–'
  return (w.tideOnly ? t('nv.about') + ' ' : '') + (w.openEnded ? `${t('nv.from').toLocaleLowerCase()} ${time(w.start)}` : `${time(w.start)}–${time(w.deadline)}`)
}
const shortDay = (d: Day): string => {
  const name = new Intl.DateTimeFormat(locale.value, { weekday: 'short', timeZone: 'Europe/Copenhagen' }).format(d.start + 12 * HOUR)
  return name.charAt(0).toLocaleUpperCase(locale.value) + name.slice(1).replace(/\.$/, '')
}
function dayBlocks(d: Day): { left: number; width: number }[] {
  const span = d.end - d.start
  return crossings.value
    .map((w) => ({ a: Math.max(w.start, d.start), b: Math.min(w.deadline, d.end) }))
    .filter((b) => b.b > b.a)
    .map((b) => ({ left: ((b.a - d.start) / span) * 100, width: ((b.b - b.a) / span) * 100 }))
}
</script>

<template>
  <div class="nv tide-page">
    <div class="screen">
      <div class="wrap">
        <NextBar :model="model" />
        <NextNotes :model="model" />
      </div>

      <div class="wrap answer" :class="[{ picked: picked !== null }, 'tone-' + (moment?.tone ?? 'unknown')]">
        <template v-if="answer">
          <h1>
            <span class="head">{{ answer.head }}</span>
            <span class="line">{{ answer.line }}</span>
          </h1>
          <p class="note">{{ answer.note }}</p>
        </template>
      </div>

      <div class="sea">
        <div
          v-if="status"
          ref="scroller"
          class="scroller"
          :class="{ grabbing }"
          tabindex="0"
          role="slider"
          :aria-label="t('nv.tide.label')"
          :aria-valuemin="0"
          :aria-valuemax="Math.round(trackW)"
          :aria-valuenow="Math.round(x(at))"
          :aria-valuetext="answer ? `${dayName(at)} ${answer.clock}, ${needleLevel === null ? '' : signed(needleLevel) + ' cm'}, ${answer.head}, ${answer.line}` : ''"
          @scroll.passive="onScroll"
          @pointerdown="onDown"
          @pointermove="onMove"
          @pointerup="onUp"
          @pointercancel="onUp"
        >
          <svg
            :width="trackW + size.w"
            :height="size.h"
            :viewBox="`${-needle} 0 ${trackW + size.w} ${size.h}`"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="nv-depth" x1="0" x2="0" y1="0" y2="1">
                <stop offset="0" class="shallow" />
                <stop offset="1" class="deep" />
              </linearGradient>
              <clipPath id="nv-sea"><path :d="water" /></clipPath>
            </defs>
            <rect v-for="n in nights" :key="n.key" :x="n.x" y="0" :width="n.w" :height="size.h" class="night" />
            <path :d="`M${-needle} ${roadY}H${trackW + size.w}`" class="road-bed" />
            <path v-for="r in road" :key="r.key" :d="`M${r.x1} ${roadY}H${r.x2}`" class="road" :class="[r.kind, { dim: r.dim }]" />
            <path :d="water" fill="url(#nv-depth)" class="water" />
            <path :d="surface" class="surface" />
            <path :d="`M${-needle} ${roadY}H${trackW + size.w}`" class="road-bed drowned" clip-path="url(#nv-sea)" />
            <g v-for="h in hours" :key="h.x" class="hour">
              <path :d="`M${h.x} ${size.h - 26}v6`" />
              <text v-if="Math.abs(h.x - x(at)) > 14" :x="h.x" :y="size.h - 8">{{ h.label }}</text>
            </g>
            <g v-for="d in days" :key="d.offset" class="day-mark">
              <path :d="`M${x(d.start)} 0V${size.h}`" />
              <text :x="x(d.start) + 10" y="22">{{ d.name }} {{ d.date }}</text>
            </g>
            <g class="now-mark"><path :d="`M${x(now)} 34V${size.h}`" /></g>
          </svg>
        </div>
        <div v-if="status && answer" class="needle" :style="{ left: needle + 'px' }" aria-hidden="true">
          <span class="flag" :class="'tone-' + flagTone">
            <b>{{ answer.when }} {{ answer.clock }}</b>
            <span v-if="needleLevel !== null">{{ signed(needleLevel) }} cm{{ measured ? '' : ' ' + t(at > weatherUntil ? 'nv.tide.noWind' : 'nv.tide.forecast') }}</span>
          </span>
          <i v-if="needleLevel !== null" class="dot" :style="{ top: y(needleLevel) + 'px' }"></i>
        </div>
      </div>

      <div v-if="status" class="wrap controls">
        <div class="jump">
          <button type="button" class="arrow" :disabled="!prevStop" :aria-label="t('nv.tide.prev')" @click="prevStop && glideTo(prevStop.t)">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
            <span v-if="prevStop" class="arrow-text">{{ stopText(prevStop)?.kind }} <b>{{ stopText(prevStop)?.time }}</b></span>
          </button>
          <button type="button" class="to-now" :disabled="picked === null" @click="glideTo(null)">{{ t('nv.now') }}</button>
          <button type="button" class="arrow" :disabled="!nextStop" :aria-label="nextStop ? `${t('nv.tide.next')}: ${stopText(nextStop)?.kind} ${stopText(nextStop)?.time}` : t('nv.tide.next')" @click="nextStop && glideTo(nextStop.t)">
            <span v-if="nextStop" class="arrow-text">{{ stopText(nextStop)?.kind }} <b>{{ stopText(nextStop)?.time }}</b></span>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg>
          </button>
        </div>
        <div class="week">
          <button
            v-for="d in days"
            :key="d.offset"
            type="button"
            :class="{ on: d.offset === currentDay }"
            :aria-pressed="d.offset === currentDay"
            :aria-label="`${d.name} ${d.date}`"
            @click="goDay(d)"
          >
            <span class="wd">{{ d.offset === 0 ? d.name : shortDay(d) }}</span>
            <span class="mini"><i v-for="b in dayBlocks(d)" :key="b.left" :style="{ left: b.left + '%', width: b.width + '%' }"></i></span>
            <span class="day-text">{{ dayText(d) }}</span>
          </button>
        </div>
      </div>
    </div>
    <div class="wrap after">
      <p>{{ t('nv.estimate') }}</p>
      <NextFoot />
    </div>
  </div>
</template>

<style scoped>
.wrap {
  width: 100%;
  max-width: 1240px;
  margin: 0 auto;
  padding-left: max(18px, env(safe-area-inset-left));
  padding-right: max(18px, env(safe-area-inset-right));
}
/* One phone screen, no page scroll needed: the sea takes what is left. */
.screen {
  display: flex;
  flex-direction: column;
  height: 100dvh;
  min-height: 560px;
  padding-top: calc(6px + env(safe-area-inset-top));
}
.answer {
  min-height: 118px;
  padding-top: 10px;
  color: var(--tone-ink);
}
.answer.picked {
  color: var(--text-primary);
}
.answer h1 {
  font-size: clamp(2.3rem, 11.4vw, 3rem);
  font-weight: 600;
  line-height: 1.02;
  letter-spacing: -0.035em;
}
.head,
.line {
  display: block;
}
.head {
  font-size: 0.5em;
  line-height: 1.3;
  letter-spacing: -0.01em;
}
.note {
  margin-top: 4px;
  color: var(--text-secondary);
}

.sea {
  position: relative;
  flex: 1;
  min-height: 200px;
  margin-top: 10px;
  overflow: hidden;
}
.scroller {
  position: absolute;
  inset: 0;
  overflow-x: auto;
  overflow-y: hidden;
  overscroll-behavior-x: contain;
  scrollbar-width: none;
  cursor: grab;
  user-select: none;
  -webkit-user-select: none;
}
.scroller::-webkit-scrollbar {
  display: none;
}
.scroller.grabbing {
  cursor: grabbing;
}
.scroller:focus-visible {
  outline-offset: -3px;
}
.scroller svg {
  display: block;
}
.shallow {
  stop-color: var(--sea-1);
}
.deep {
  stop-color: var(--sea-2);
}
.tide-page {
  --sea-1: #3f8797;
  --sea-2: #16495a;
  --night: rgba(27, 43, 46, 0.06);
}
@media (prefers-color-scheme: dark) {
  .tide-page {
    --sea-1: #2f7385;
    --sea-2: #0f3341;
    --night: rgba(0, 0, 0, 0.35);
  }
}
.night {
  fill: var(--night);
}
.surface {
  fill: none;
  stroke: var(--sea-2);
  stroke-width: 1.5;
}
/* The road is dashed where it can't be used, and shows through the water
   where the tide is over it. */
.road-bed {
  stroke: var(--text-muted);
  stroke-width: 2;
  stroke-dasharray: 2 5;
}
.road-bed.drowned {
  stroke: rgba(255, 255, 255, 0.6);
}
.road {
  stroke-width: 9;
}
.road.go {
  stroke: var(--go-block);
}
.road.dim {
  stroke-opacity: 0.5;
}
.road.late {
  stroke: var(--wait-block);
}
.hour path {
  stroke: rgba(255, 255, 255, 0.55);
}
.hour text {
  fill: rgba(255, 255, 255, 0.9);
  font-size: 13px;
  text-anchor: middle;
}
.day-mark path {
  stroke: var(--text-primary);
  stroke-opacity: 0.18;
}
.day-mark text {
  fill: var(--text-primary);
  font-size: 14px;
  font-weight: 600;
}
.now-mark path {
  stroke: var(--text-primary);
  stroke-width: 1.5;
  stroke-dasharray: 3 4;
}
.needle {
  position: absolute;
  top: 34px;
  bottom: 0;
  width: 2px;
  margin-left: -1px;
  background: var(--text-primary);
  pointer-events: none;
}
.flag {
  position: absolute;
  top: 0;
  left: 0;
  display: flex;
  gap: 8px;
  padding: 4px 10px;
  background: var(--tone);
  color: var(--on);
  font-size: 0.92rem;
  white-space: nowrap;
}
.dot {
  position: absolute;
  left: 50%;
  width: 16px;
  height: 16px;
  margin: -42px 0 0 -8px;
  border: 3px solid var(--text-primary);
  border-radius: 50%;
  background: var(--page);
}

.controls {
  padding-top: 10px;
  padding-bottom: calc(10px + env(safe-area-inset-bottom));
}
.jump {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  gap: 8px;
}
.jump button {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 52px;
  padding: 0 12px;
  border: 0;
  border-radius: 10px;
  background: var(--lane);
  white-space: nowrap;
  cursor: pointer;
}
.jump button:last-child {
  justify-content: flex-end;
}
.jump button:disabled {
  opacity: 0.45;
  cursor: default;
}
.arrow-text {
  font-size: 0.86rem;
  line-height: 1.25;
}
.arrow-text b {
  display: block;
  font-size: 1.05rem;
}
.arrow:last-child .arrow-text {
  text-align: right;
}
.to-now {
  padding: 0 18px !important;
  font-weight: 600;
}
.to-now:not(:disabled) {
  background: var(--text-primary) !important;
  color: var(--page) !important;
}
.jump svg {
  flex: none;
  width: 20px;
  height: 20px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2.2;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.week {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 8px;
  margin-top: 6px;
}
.week button {
  min-height: 48px;
  padding: 8px 0 6px;
  border: 0;
  background: none;
  font-size: 0.84rem;
  text-align: left;
  color: var(--text-secondary);
  white-space: nowrap;
  cursor: pointer;
}
.week .on {
  color: var(--text-primary);
  font-weight: 600;
}
.mini {
  position: relative;
  display: block;
  height: 12px;
  margin-top: 4px;
  background: var(--lane);
}
.mini i {
  position: absolute;
  inset-block: 0;
  background: var(--go-block);
}
/* Noon, the one mark needed to read the strip as a day. */
.mini::after {
  content: '';
  position: absolute;
  inset-block: 0;
  left: 50%;
  width: 1px;
  background: var(--text-primary);
}
.on .mini {
  box-shadow: 0 0 0 2px var(--page), 0 0 0 4px var(--text-primary);
}
.day-text {
  display: none;
}
.after {
  display: grid;
  gap: 16px;
  padding-top: 24px;
  padding-bottom: calc(28px + env(safe-area-inset-bottom));
  color: var(--text-secondary);
  font-size: 0.88rem;
}

@media (min-width: 700px) {
  .answer {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    min-height: 0;
    padding-top: 14px;
  }
  .answer h1 {
    font-size: 4.6rem;
  }
  .head {
    font-size: 0.36em;
  }
  .note {
    font-size: 1.15rem;
  }
  .controls {
    display: grid;
    grid-template-columns: minmax(0, 26rem) minmax(0, 1fr);
    align-items: center;
    gap: 40px;
    padding-block: 16px;
  }
  .week {
    margin: 0;
    gap: 14px;
  }
  .week button {
    font-size: 0.95rem;
  }
  @media (min-width: 1100px) and (min-height: 600px) {
    .day-text {
      display: block;
      margin-top: 6px;
      font-size: 0.86rem;
      font-weight: 400;
    }
  }
}
/* A phone on its side: everything smaller, the sea still gets most of it. */
@media (max-height: 480px) and (min-width: 560px) {
  .screen {
    min-height: 320px;
  }
  .answer {
    min-height: 0;
    padding-top: 0;
  }
  .answer h1 {
    font-size: 2rem;
  }
  .head {
    display: inline;
    margin-right: 10px;
    font-size: 0.6em;
  }
  .line {
    display: inline;
  }
  .sea {
    min-height: 130px;
    margin-top: 4px;
  }
  .controls {
    padding-block: 6px;
  }
}
</style>
