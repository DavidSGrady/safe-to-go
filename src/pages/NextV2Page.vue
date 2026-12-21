<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useCrossings, type Crossing, type Day } from '@/next/useCrossings'
import { useThemeColor } from '@/next/useThemeColor'
import { rememberFrontPageDay } from '@/next/frontPageDay'
import NextBar from '@/next/NextBar.vue'
import NextNotes from '@/next/NextNotes.vue'
import NextFoot from '@/next/NextFoot.vue'
import '@/next/messages'
import '@/next/next.css'

// Proposal /next-v2, "Køreplan": the answer for right now as one big time, and
// the whole week under it as a timetable. For someone who already knows what
// the colours mean and wants to read a time and close the page again.

const { t } = useI18n()
const model = useCrossings()
const { status, live, days, crossings, limit, levelAt, now, weatherUntil, stationId, time, duration, signed, dayName } = model

const heroEl = ref<HTMLElement | null>(null)
useThemeColor(heroEl, () => live.value?.tone)

const hero = computed(() => {
  const m = live.value
  if (!m) return null
  const w = m.window
  const plain = (big: string, sub: string) => ({ kind: null, big: null, title: big, day: null, sub })
  if (w?.openEnded) return plain(t('nv.go'), t('nv.noEnd'))
  if (m.phase === 'soon' && m.next && m.next.start <= m.t) return plain(t('nv.soon'), t('verdict.approachingSoon'))
  const at = w ? w.deadline : m.phase === 'unknown' ? null : (m.next?.start ?? null)
  if (at === null) return plain(m.phase === 'unknown' ? t('nv.unknown') : t('nv.noWindow'), '')
  const day = dayName(at)
  return {
    kind: t(w ? 'nv.latest' : 'nv.from'),
    big: time(at),
    title: null,
    day: day === t('common.today') ? null : day,
    sub:
      (w ? '' : t('nv.' + m.phase) + '. ') +
      t(w ? 'nv.board.latestIn' : 'nv.board.fromIn', { duration: duration(at - m.t) }),
  }
})

// --- The board ---
interface Block {
  left: number
  width: number
  kind: 'go' | 'late' | 'dark'
}
interface Slot {
  key: number
  text: string
  /** Any of it in daylight: these are the ones most people drive in. */
  light: boolean
  past: boolean
  tideOnly: boolean
}

const pos = (d: Day, ms: number): number => ((ms - d.start) / (d.end - d.start)) * 100

function blocksFor(d: Day): Block[] {
  const out: Block[] = []
  const add = (from: number, to: number, kind: Block['kind']) => {
    const a = Math.max(from, d.start)
    const b = Math.min(to, d.end)
    if (b > a) out.push({ left: pos(d, a), width: pos(d, b) - pos(d, a), kind })
  }
  for (const w of crossings.value) {
    if (w.end <= d.start || w.start >= d.end) continue
    add(w.start, w.deadline, 'go')
    add(w.deadline, w.end, 'late')
  }
  add(d.start, d.rise, 'dark')
  add(d.set, d.end, 'dark')
  return out
}

function slotsFor(d: Day): Slot[] {
  return crossings.value
    .filter((w) => w.deadline > d.start && w.start < d.end)
    .map((w: Crossing) => ({
      key: w.start,
      // A window from the evening before is listed there; here only its end is news.
      text:
        (w.tideOnly ? t('nv.about') + ' ' : '') +
        (w.openEnded
          ? `${t('nv.from').toLocaleLowerCase()} ${time(Math.max(w.start, d.start))}`
          : w.start < d.start
            ? t('nv.until', { time: time(w.deadline) })
            : `${time(w.start)}–${time(w.deadline)}`),
      light: w.deadline > d.rise && w.start < d.set,
      past: w.deadline < now.value,
      tideOnly: w.tideOnly,
    }))
}

// One scale for the whole week, so a high tide on Friday can be compared with
// one on Tuesday by eye.
const CURVE_STEP = 20 * 60_000
const curves = computed(() => {
  const series = days.value.map((d) => {
    const pts: { x: number; v: number; wind: boolean }[] = []
    for (let ms = d.start; ms <= d.end; ms += CURVE_STEP) {
      const v = levelAt(ms)
      if (v !== null) pts.push({ x: pos(d, ms), v, wind: ms <= weatherUntil.value })
    }
    return pts
  })
  const all = series.flat().map((p) => p.v).concat(limit.value)
  const lo = Math.min(...all) - 12
  const hi = Math.max(...all) + 12
  const y = (v: number) => 100 - ((v - lo) / (hi - lo)) * 100
  const path = (pts: { x: number; v: number }[]) =>
    pts.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(2)} ${y(p.v).toFixed(2)}`).join('')
  return {
    limitY: y(limit.value),
    lines: series.map((pts) => path(pts.filter((p) => p.wind))),
    // Where the weather forecast ends the tide table starts from another level:
    // drawn as its own dashed line, not as if the water jumped.
    tideLines: series.map((pts) => path(pts.filter((p) => !p.wind))),
  }
})

const rows = computed(() =>
  days.value.map((d, i) => ({
    ...d,
    blocks: blocksFor(d),
    slots: slotsFor(d),
    line: curves.value.lines[i],
    tideLine: curves.value.tideLines[i],
    nowAt: now.value >= d.start && now.value < d.end ? pos(d, now.value) : null,
    tideOnly: slotsFor(d).some((s) => s.tideOnly),
  })),
)

// --- One day unfolded: its moments in order, like the calling points of a train. ---
const openDay = ref<number | null>(null)
const toggleDay = (offset: number) => (openDay.value = openDay.value === offset ? null : offset)

interface Stop {
  t: number
  label: string
  level: number | null
  tone: 'go' | 'last' | 'stop' | 'tide'
}
function stopsFor(d: Day): Stop[] {
  const out: Stop[] = []
  const add = (ms: number, label: string, tone: Stop['tone'], withLevel = true) => {
    if (ms >= d.start && ms < d.end) out.push({ t: ms, label, tone, level: withLevel ? levelAt(ms) : null })
  }
  crossings.value.forEach((w, i) => {
    add(w.start, t('nv.fromSub'), 'go')
    add(w.lowAt, t('nv.board.low'), 'tide')
    add(w.deadline, t('nv.latestSub'), 'last')
    if (w.floodsAt !== null) add(w.floodsAt, t('nv.board.floods'), 'stop')
    // High water: the top of the curve between this window and the next.
    const next = crossings.value[i + 1]
    if (!next) return
    let top = w.end
    let best = -Infinity
    for (let ms = w.end; ms <= next.start; ms += 5 * 60_000) {
      const v = levelAt(ms)
      if (v !== null && v > best) {
        best = v
        top = ms
      }
    }
    add(top, t('nv.board.high'), 'tide')
  })
  return out.sort((a, b) => a.t - b.t)
}
const openStops = computed(() => {
  const d = days.value.find((x) => x.offset === openDay.value)
  return d ? stopsFor(d) : []
})

// --- Mouse: one vertical line through every day, with each day's level. ---
const hover = ref<{ pct: number; offset: number } | null>(null)
function onMove(e: PointerEvent, offset: number): void {
  if (e.pointerType !== 'mouse') return
  const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
  hover.value = { pct: Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100)), offset }
}
function hoverText(d: Day): { time: string; level: string } | null {
  if (!hover.value) return null
  // Whole ten minutes, the resolution DMI measures in.
  const ms = Math.round((d.start + (hover.value.pct / 100) * (d.end - d.start)) / 600_000) * 600_000
  const v = levelAt(ms)
  return { time: time(ms), level: v === null ? '' : `${signed(v)} cm` }
}

const HOURS = [0, 6, 12, 18, 24]
</script>

<template>
  <div class="nv board-page">
    <header ref="heroEl" class="hero" :class="'tone-' + (live?.tone ?? 'unknown')">
      <div class="wrap">
        <NextBar :model="model" on-color />
        <div v-if="hero" class="answer">
          <h1 v-if="hero.big" class="big">
            <span class="kind">{{ hero.kind }}<template v-if="hero.day"> · {{ hero.day }}</template></span>
            <span class="time">{{ hero.big }}</span>
          </h1>
          <h1 v-else class="big none">{{ hero.title }}</h1>
          <div class="facts">
            <p v-if="hero.sub" class="lead">{{ hero.sub }}</p>
            <p v-if="live && live.level !== null" class="level">
              {{ t('nv.now') }} {{ signed(live.level) }} cm
              <span v-if="status?.rising !== null" :aria-label="status?.rising ? t('common.rising') : t('common.falling')">{{ status?.rising ? '↗' : '↘' }}</span>
              <span class="soft">{{ t('nv.limit', { cm: limit }) }}</span>
            </p>
          </div>
        </div>
        <div v-else class="answer" aria-busy="true"></div>
      </div>
    </header>

    <main class="wrap">
      <NextNotes :model="model" class="notes" />
      <section v-if="status" class="board" :aria-label="t('nv.board.title')" @pointerleave="hover = null">
        <div class="axis" aria-hidden="true">
          <span class="axis-track"><span v-for="h in HOURS" :key="h" :style="{ left: (h / 24) * 100 + '%' }">{{ String(h).padStart(2, '0') }}</span></span>
        </div>
        <article v-for="d in rows" :key="d.offset" class="day" :class="{ open: openDay === d.offset, today: d.offset === 0 }">
          <button
            type="button"
            class="head"
            :aria-expanded="openDay === d.offset"
            :aria-label="t('nv.board.open', { day: `${d.name} ${d.date}` }) + ': ' + (d.slots.map((s) => s.text + (s.past ? ` (${t('nv.passed')})` : '')).join(', ') || t('nv.board.none'))"
            @click="toggleDay(d.offset)"
          >
            <span class="name"><strong>{{ d.name }}</strong><span class="date">{{ d.date }}</span></span>
            <span class="slots">
              <span v-for="s in d.slots" :key="s.key" class="slot" :class="{ light: s.light, past: s.past }">{{ s.text }}</span>
              <span v-if="!d.slots.length" class="slot">{{ t('nv.board.none') }}</span>
            </span>
            <span class="lane" @pointermove="onMove($event, d.offset)">
              <span
                v-for="b in d.blocks"
                :key="b.kind + b.left"
                class="block"
                :class="b.kind"
                :style="{ left: b.left + '%', width: b.width + '%' }"
              ></span>
              <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                <path :d="d.line" class="surface" vector-effect="non-scaling-stroke" />
                <path :d="d.tideLine" class="surface tide-only" vector-effect="non-scaling-stroke" />
                <path :d="`M0 ${curves.limitY}H100`" class="limit" vector-effect="non-scaling-stroke" />
                <!-- The same lines in white where they cross the green. -->
                <clipPath :id="`nv-go-${d.offset}`">
                  <rect v-for="b in d.blocks.filter((x) => x.kind === 'go')" :key="b.left" :x="b.left" y="0" :width="b.width" height="100" />
                </clipPath>
                <g :clip-path="`url(#nv-go-${d.offset})`" class="on-go">
                  <path :d="d.line" class="surface" vector-effect="non-scaling-stroke" />
                  <path :d="d.tideLine" class="surface tide-only" vector-effect="non-scaling-stroke" />
                  <path :d="`M0 ${curves.limitY}H100`" class="limit" vector-effect="non-scaling-stroke" />
                </g>
              </svg>
              <span v-for="h in [6, 12, 18]" :key="h" class="tick" :class="{ noon: h === 12 }" :style="{ left: (h / 24) * 100 + '%' }"><small v-if="openDay === d.offset">{{ String(h).padStart(2, '0') }}</small></span>
              <span v-if="d.nowAt !== null" class="now" :style="{ left: d.nowAt + '%' }"></span>
              <template v-if="hover">
                <span class="cross" :style="{ left: hover.pct + '%' }"></span>
                <span class="tip" :class="{ flip: hover.pct > 82, main: hover.offset === d.offset }" :style="{ left: hover.pct + '%' }">
                  <b v-if="hover.offset === d.offset">{{ hoverText(d)?.time }}</b> {{ hoverText(d)?.level }}
                </span>
              </template>
            </span>
          </button>
          <div v-if="openDay === d.offset" class="detail">
            <ol class="stops">
              <li v-for="s in openStops" :key="s.t + s.label" :class="s.tone">
                <time>{{ time(s.t) }}</time>
                <span>{{ s.label }}</span>
                <span class="cm">{{ s.level === null ? '' : `${signed(s.level)} cm` }}</span>
              </li>
            </ol>
            <p class="aside">
              {{ t('nv.board.sun', { rise: time(d.rise), set: time(d.set) }) }}
              <RouterLink to="/" @click="rememberFrontPageDay(stationId, d.offset)">{{ t('nv.allLevels') }}</RouterLink>
            </p>
            <p v-if="d.tideOnly" class="aside">{{ t('nv.tideOnlyNote') }}</p>
          </div>
        </article>
        <p class="key">
          {{ t('nv.dim') }}
          <template v-if="rows.some((d) => d.tideOnly)">{{ t('nv.aboutNote') }}</template>
          {{ t('nv.estimate') }}
        </p>
      </section>
      <NextFoot class="foot" />
    </main>
  </div>
</template>

<style scoped>
.wrap {
  max-width: 1240px;
  margin: 0 auto;
  padding-left: max(18px, env(safe-area-inset-left));
  padding-right: max(18px, env(safe-area-inset-right));
}
.hero {
  background: var(--tone);
  color: var(--on);
  padding: calc(6px + env(safe-area-inset-top)) 0 20px;
}
.answer {
  min-height: 148px;
  padding-top: 8px;
}
.big {
  display: block;
  font-weight: 600;
}
.kind {
  display: block;
  font-size: 1.25rem;
  line-height: 1.2;
}
.time {
  display: block;
  margin-left: -0.05em;
  font-size: clamp(5.4rem, 27vw, 8.4rem);
  line-height: 0.95;
  letter-spacing: -0.055em;
}
.big.none {
  padding-top: 24px;
  font-size: 2rem;
  line-height: 1.1;
}
.facts {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 2px 20px;
  margin-top: 8px;
  font-size: 1rem;
}
.lead {
  font-weight: 500;
}
.soft {
  margin-left: 8px;
  color: var(--on-soft);
}
.notes {
  margin-top: 14px;
}

.board {
  padding-top: 6px;
}
.axis {
  height: 20px;
  color: var(--text-secondary);
  font-size: 0.78rem;
}
.axis-track {
  position: relative;
  display: block;
}
.axis-track span {
  position: absolute;
  transform: translateX(-50%);
}
.axis-track span:first-child {
  transform: none;
}
.axis-track span:last-child {
  transform: translateX(-100%);
}
.day {
  border-bottom: 1px solid var(--border);
}
.head {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: baseline;
  gap: 7px 12px;
  width: 100%;
  padding: 11px 0 12px;
  border: 0;
  background: none;
  text-align: left;
  cursor: pointer;
}
.name {
  display: flex;
  align-items: baseline;
  gap: 7px;
  white-space: nowrap;
}
.name strong {
  font-weight: 600;
}
.date {
  color: var(--text-muted);
  font-size: 0.84rem;
}
.slots {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 0 14px;
}
.slot {
  font-size: 0.98rem;
  white-space: nowrap;
}
.slot.light {
  font-weight: 600;
}
.slot.past {
  color: var(--text-muted);
  font-weight: 400;
  text-decoration: line-through;
}
.lane {
  position: relative;
  grid-column: 1 / -1;
  display: block;
  height: 22px;
  background: var(--lane);
  transition: height 0.28s cubic-bezier(0.2, 0.8, 0.2, 1);
}
.block {
  position: absolute;
  inset-block: 0;
}
.block.go {
  background: var(--go-block);
}
.block.dark {
  top: auto;
  height: 4px;
  background: var(--text-primary);
}
.tick {
  position: absolute;
  inset-block: 0;
  width: 1px;
  background: var(--text-primary);
  opacity: 0.14;
}
.tick.noon {
  opacity: 0.4;
}
.tick small {
  position: absolute;
  bottom: 6px;
  left: 4px;
  font-size: 0.78rem;
}
.day.open .tick {
  opacity: 0.75;
}
.block.late {
  background: var(--wait-block);
}
.lane svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  opacity: 0;
  transition: opacity 0.28s;
}
.surface {
  fill: none;
  stroke: var(--text-primary);
  stroke-width: 2;
  stroke-linejoin: round;
}
.limit {
  fill: none;
  stroke: var(--stop-ink);
  stroke-width: 1.25;
  stroke-dasharray: 3 3;
}
.on-go path {
  stroke: #fff;
}
.day.open .lane {
  height: 128px;
}
.day.open .lane svg {
  opacity: 1;
}
.now {
  position: absolute;
  inset-block: -5px;
  width: 3px;
  margin-left: -1.5px;
  background: var(--text-primary);
  box-shadow: 0 0 0 1.5px var(--page);
}
.cross {
  position: absolute;
  inset-block: 0;
  width: 1px;
  background: var(--text-primary);
}
.tip {
  position: absolute;
  top: 4px;
  margin-left: 6px;
  padding: 1px 6px;
  background: var(--surface);
  color: var(--text-primary);
  font-size: 0.8rem;
  white-space: nowrap;
  pointer-events: none;
}
.tip.flip {
  margin-left: -6px;
  transform: translateX(-100%);
}

.detail {
  padding: 2px 0 18px;
}
.stops {
  margin: 0;
  padding: 0;
  list-style: none;
}
.stops li {
  position: relative;
  display: grid;
  grid-template-columns: 3.4rem minmax(0, 1fr) auto;
  align-items: baseline;
  gap: 12px;
  padding: 6px 0 6px 20px;
  color: var(--text-secondary);
}
/* The line between the stops takes the colour of what the road is doing. */
.stops li::before {
  content: '';
  position: absolute;
  left: 3px;
  top: 0;
  bottom: 0;
  width: 3px;
  background: var(--border-strong);
}
.stops li::after {
  content: '';
  position: absolute;
  left: 0;
  top: 13px;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: var(--page);
  box-shadow: inset 0 0 0 2px var(--text-muted);
}
.stops .go,
.stops .last {
  color: var(--text-primary);
  font-weight: 600;
}
.stops .go::after {
  background: var(--go-ink);
  box-shadow: none;
}
.stops .last::after {
  background: var(--wait-block);
  box-shadow: none;
}
.stops .stop::after {
  background: var(--stop-ink);
  box-shadow: none;
}
.cm {
  color: var(--text-secondary);
  font-weight: 400;
}
.aside {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 4px 20px;
  padding-top: 10px;
  color: var(--text-secondary);
  font-size: 0.9rem;
}
.key {
  padding: 12px 0 0;
  color: var(--text-secondary);
  font-size: 0.84rem;
}
.foot {
  padding: 32px 0 calc(28px + env(safe-area-inset-bottom));
}

@media (min-width: 900px) {
  .answer {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: 40px;
    min-height: 0;
    padding: 18px 0 8px;
  }
  .time {
    font-size: 10.5rem;
    line-height: 0.86;
  }
  .kind {
    font-size: 1.6rem;
  }
  .facts {
    flex-direction: column;
    align-items: flex-end;
    font-size: 1.2rem;
    text-align: right;
  }
  .board {
    padding-top: 20px;
  }
  .axis,
  .head {
    display: grid;
    grid-template-columns: 9.5rem minmax(0, 1fr) 17.5rem;
    align-items: center;
    gap: 24px;
  }
  .axis {
    height: 22px;
    font-size: 0.82rem;
  }
  .axis-track {
    grid-column: 2;
    height: 18px;
  }
  .head {
    padding: 8px 0;
  }
  .name {
    grid-area: 1 / 1;
    flex-direction: column;
    gap: 0;
  }
  .name strong {
    font-size: 1.12rem;
  }
  .lane {
    grid-area: 1 / 2;
    height: 62px;
  }
  .lane svg {
    opacity: 1;
  }
  .slots {
    grid-area: 1 / 3;
    justify-content: flex-start;
    gap: 2px 20px;
  }
  .slot {
    font-size: 1.08rem;
  }
  .day.open .lane {
    height: 180px;
  }
  .day.open .name,
  .day.open .slots {
    align-self: start;
    padding-top: 6px;
  }
  .detail {
    display: grid;
    padding: 6px calc(17.5rem + 24px) 22px calc(9.5rem + 24px);
  }
}
</style>
