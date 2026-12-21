<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useCrossings, type Crossing } from '@/next/useCrossings'
import { useTrip, type Leg, type LegName } from '@/next/useTrip'
import NextBar from '@/next/NextBar.vue'
import NextNotes from '@/next/NextNotes.vue'
import NextFoot from '@/next/NextFoot.vue'
import '@/next/messages'
import '@/next/next.css'

// Proposal /next-v4, "Din tur": there and back as two departures with the tide
// between them. Suggests the next trip that works; saved, it is what the page
// opens on, and it says whether the newest forecast has moved the times.

const { t } = useI18n()
const model = useCrossings()
const { status, live, days, limit, levelAt, now, crossings, time, duration, signed, dayName, fmtDate } = model
const { saved, legs, direction, closures, stay, sameWindow, tooShort, optionsFor, pick, save, remove, undoRemove, setDirection } = useTrip(model)

const legList = computed<Leg[]>(() => (legs.value ? [legs.value.out, legs.value.home] : []))
const legName = (n: LegName): string => t(n === 'out' ? 'nv.trip.out' : 'nv.trip.home')

const toneFor = (l: Leg): string => (l.state === 'open' ? (l.name === 'out' && tooShort.value ? 'ahead' : 'open') : l.state === 'gone' ? 'gone' : l.state)
/** The day a leg is on: that of its last departure, if it has one. */
const dayOf = (l: Leg): number => (l.window?.openEnded ? Math.max(l.span.start, now.value) : l.latest)
function legLine(l: Leg): string {
  if (l.state === 'passed') return t('nv.trip.passed')
  if (l.state === 'gone') return t('nv.trip.gone')
  if (l.window?.openEnded) return t('nv.noEnd')
  if (l.name === 'out' && tooShort.value) return t('nv.trip.staySameNo')
  if (l.state === 'open') return t('nv.board.latestIn', { duration: duration(l.latest - now.value) })
  return `${t('nv.fromSub')} ${dayName(l.span.start) === dayName(l.span.deadline) ? '' : dayName(l.span.start).toLocaleLowerCase() + ' '}${time(l.span.start)}${soon(l.span.start)}`
}
/** "…, om 3 t 10 min" for anything within the day. */
const soon = (ms: number): string =>
  ms > now.value && ms - now.value < 24 * 3_600_000 ? `, ${t('nv.in', { duration: duration(ms - now.value) })}` : ''
const savedWhen = computed(() =>
  saved.value ? `${dayName(saved.value.savedAt).toLocaleLowerCase()} ${time(saved.value.savedAt)}` : '',
)
const changeText = (l: Leg): string =>
  l.change ? t('nv.trip.' + l.change.key, { duration: duration(l.change.by), when: savedWhen.value }) : ''

const between = computed(() => {
  const c = closures.value
  const l = legs.value
  // Once the way out is behind them, only the way home matters.
  if (!l?.out.window || !l.home.window || l.out.state === 'passed') return ''
  if (sameWindow.value) return tooShort.value ? '' : t('nv.trip.staySame')
  if (c.length === 0) return ''
  if (c.length === 1) return t('nv.trip.stayClosed', { from: time(c[0].from), to: time(c[0].to) })
  return t('nv.trip.stayClosedMany', { count: c.length })
})
function longDuration(ms: number): string {
  const d = Math.floor(ms / 86_400_000)
  return d > 0 ? t('nv.trip.days', { days: d, hours: Math.floor((ms % 86_400_000) / 3_600_000) }) : duration(ms)
}

// --- The tide between the two departures ---
const sea = computed(() => {
  const l = legs.value
  if (!l || !status.value) return null
  const from = l.out.span.start - 30 * 60_000
  const lastEnd = l.home.window?.end ?? l.home.span.deadline
  const to = lastEnd + 60 * 60_000
  const step = Math.max(10, Math.round((to - from) / 60_000 / 160)) * 60_000
  const pts: { x: number; v: number }[] = []
  const x = (ms: number) => ((ms - from) / (to - from)) * 100
  for (let ms = from; ms <= to; ms += step) {
    const v = levelAt(ms)
    if (v !== null) pts.push({ x: x(ms), v })
  }
  const last = levelAt(to)
  if (last !== null) pts.push({ x: 100, v: last })
  if (pts.length < 2) return null
  const vs = pts.map((p) => p.v).concat(limit.value)
  const lo = Math.min(...vs)
  const hi = Math.max(...vs)
  const y = (v: number) => 84 - ((v - lo) / (hi - lo || 1)) * 80
  const line = pts.map((p) => `L${p.x.toFixed(2)} ${y(p.v).toFixed(2)}`).join('')
  return {
    fill: `M${pts[0].x.toFixed(2)} 100${line}L${pts[pts.length - 1].x.toFixed(2)} 100Z`,
    roadY: y(limit.value),
    road: crossings.value
      .filter((w) => w.end > from && w.start < to)
      .map((w) => ({
        key: w.start,
        go: `M${Math.max(0, x(w.start))} ${y(limit.value)}H${Math.min(100, x(w.deadline))}`,
        late: `M${Math.max(0, x(w.deadline))} ${y(limit.value)}H${Math.min(100, x(w.end))}`,
      })),
    // Day names at each midnight, once the trip spans more than one day.
    days: days.value.filter((d) => d.start > from && d.start < to - 3 * 3_600_000).map((d) => ({ x: x(d.start), name: d.name })),
    nowX: now.value > from && now.value < to ? x(now.value) : null,
  }
})

// --- Choosing another window ---
const choosing = ref<LegName | null>(null)
const choices = computed(() => {
  if (!choosing.value) return []
  const list = optionsFor(choosing.value)
  return days.value
    .map((d) => ({
      day: d,
      windows: list
        .filter((w) => w.start >= d.start && w.start < d.end)
        .concat(d.offset === 0 ? list.filter((w) => w.start < d.start) : [])
        .sort((a, b) => a.start - b.start)
        .map((w) => ({ w, light: w.deadline > d.rise && w.start < d.set })),
    }))
    .filter((g) => g.windows.length)
})
const askHome = ref(false)
function toggleChoosing(n: LegName): void {
  choosing.value = choosing.value === n ? null : n
  askHome.value = false
}
function choose(w: Crossing): void {
  const homeMoved = !!choosing.value && pick(choosing.value, w)
  // The new way out took the old way home with it: ask, don't guess in silence.
  choosing.value = homeMoved && saved.value ? 'home' : null
  askHome.value = choosing.value === 'home'
}
const isChosen = (w: Crossing): boolean => !!choosing.value && legs.value?.[choosing.value].span.start === w.start

// --- Deleting can be taken back for a few seconds. ---
const justRemoved = ref(false)
let removedTimer: ReturnType<typeof setTimeout> | undefined
onBeforeUnmount(() => clearTimeout(removedTimer))
function removeTrip(): void {
  remove()
  choosing.value = null
  justRemoved.value = true
  clearTimeout(removedTimer)
  removedTimer = setTimeout(() => (justRemoved.value = false), 8000)
}
function undo(): void {
  undoRemove()
  justRemoved.value = false
}

// --- Share: plain text, so it reads the same in Messenger and in a text message. ---
const copied = ref(false)
let copiedTimer: ReturnType<typeof setTimeout> | undefined
onBeforeUnmount(() => clearTimeout(copiedTimer))
async function share(): Promise<void> {
  const l = legs.value
  if (!l) return
  const day = (ms: number) => `${dayName(ms).toLocaleLowerCase()} ${fmtDate(ms)}`
  const text = t('nv.trip.shareText', {
    out: t(direction.value === 'island' ? 'nv.trip.toIsland' : 'nv.trip.toMainland'),
    outDay: day(l.out.latest),
    outTime: time(l.out.latest),
    home: legName('home'),
    homeDay: day(l.home.span.deadline),
    homeTime: time(l.home.span.deadline),
  })
  const url = 'https://www.kørtilmandø.dk'
  try {
    if (navigator.share) return await navigator.share({ text: `${text} ${url}` })
    await navigator.clipboard.writeText(`${text} ${url}`)
    copied.value = true
    clearTimeout(copiedTimer)
    copiedTimer = setTimeout(() => (copied.value = false), 3000)
  } catch {
    // Closed the share sheet, or no clipboard permission: nothing to report.
  }
}
</script>

<template>
  <div class="nv trip-page">
    <div class="wrap">
      <NextBar :model="model" />
      <NextNotes :model="model" class="notes" />
      <div class="title">
        <h1>{{ saved ? t('nv.trip.savedTitle') : t('nv.trip.title') }}</h1>
        <div class="dir" role="group">
          <button type="button" :aria-pressed="direction === 'island'" @click="setDirection('island')">{{ t('nv.trip.toIsland') }}</button>
          <button type="button" :aria-pressed="direction === 'mainland'" @click="setDirection('mainland')">{{ t('nv.trip.toMainland') }}</button>
        </div>
      </div>
      <p v-if="live && live.level !== null" class="level">
        {{ t('nv.now') }} {{ signed(live.level) }} cm
        <span v-if="status?.rising !== null" :aria-label="status?.rising ? t('common.rising') : t('common.falling')">{{ status?.rising ? '↗' : '↘' }}</span>
        <span class="phase" :class="'tone-' + live.tone">{{ t('nv.' + live.phase) }}</span>
      </p>
    </div>

    <main v-if="legs">
      <div class="journey">
        <section v-for="l in legList" :key="l.name" class="leg" :class="[toneFor(l), l.name]">
          <div class="leg-in">
            <div class="leg-top">
              <h2>{{ legName(l.name) }}, {{ dayName(dayOf(l)).toLocaleLowerCase() }} {{ fmtDate(dayOf(l)) }}</h2>
              <button
                v-if="l.state !== 'passed'"
                type="button"
                class="change"
                :aria-expanded="choosing === l.name"
                @click="toggleChoosing(l.name)"
              >
                {{ choosing === l.name ? t('nv.trip.close') : t('nv.trip.change') }}
              </button>
            </div>
            <p class="when" :class="{ no: l.name === 'out' && tooShort }"><span>{{ t(l.window?.openEnded ? 'nv.from' : 'nv.latest') }}</span> <strong>{{ time(l.window?.openEnded ? l.span.start : l.latest) }}</strong></p>
            <p class="line">{{ legLine(l) }}</p>
            <p v-if="l.window?.tideOnly" class="line">{{ t('nv.tideOnlyNote') }}</p>
            <p v-if="l.change" class="moved" :class="l.change.key">{{ changeText(l) }}</p>
          </div>
        </section>

        <div class="sea">
          <svg v-if="sea" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <path :d="`M0 ${sea.roadY}H100`" class="bed" vector-effect="non-scaling-stroke" />
            <path :d="sea.fill" class="water" />
            <g v-for="r in sea.road" :key="r.key">
              <path :d="r.go" class="road go" vector-effect="non-scaling-stroke" />
              <path :d="r.late" class="road late" vector-effect="non-scaling-stroke" />
            </g>
            <path v-if="sea.nowX !== null" :d="`M${sea.nowX} 0V100`" class="now" vector-effect="non-scaling-stroke" />
          </svg>
          <div v-if="sea" class="sea-days" aria-hidden="true">
            <span v-for="d in sea.days" :key="d.x" :style="{ left: d.x + '%' }">{{ sea.days.length > 2 ? d.name.slice(0, 3) : d.name }}</span>
          </div>
          <div class="sea-text">
            <p v-if="between">{{ between }}</p>
            <p v-if="between && stay > 0">{{ t(direction === 'island' ? 'nv.trip.stay' : 'nv.trip.stayMainland', { duration: longDuration(stay) }) }}</p>
          </div>
        </div>

        <div v-if="choosing" class="choices" :class="choosing">
          <p v-if="askHome" class="ask" role="status">{{ t('nv.trip.alsoHome') }}</p>
          <div v-for="g in choices" :key="g.day.offset" class="choice-day">
            <p>{{ g.day.name }} <span>{{ g.day.date }}</span></p>
            <div>
              <button
                v-for="c in g.windows"
                :key="c.w.start"
                type="button"
                :class="{ light: c.light, chosen: isChosen(c.w) }"
                :aria-pressed="isChosen(c.w)"
                @click="choose(c.w)"
              >
                {{ c.w.tideOnly ? t('nv.about') + ' ' : '' }}{{ time(c.w.start) }}–{{ time(c.w.deadline) }}
              </button>
            </div>
          </div>
        </div>
      </div>

      <div class="wrap actions">
        <button v-if="!saved && !tooShort" type="button" class="primary" @click="save()">{{ t('nv.trip.save') }}</button>
        <button v-if="!tooShort && !legList.some((l) => l.window?.openEnded)" type="button" class="quiet" @click="share()"><span role="status">{{ copied ? t('nv.trip.copied') : t('nv.trip.share') }}</span></button>
        <button v-if="saved" type="button" class="quiet" @click="removeTrip()">{{ t('nv.trip.remove') }}</button>
        <button v-else-if="justRemoved" type="button" class="quiet" @click="undo()">{{ t('nv.trip.undo') }}</button>
        <p v-if="!saved && !tooShort">{{ t('nv.trip.saveNote') }}</p>
      </div>
    </main>
    <p v-else-if="status" class="wrap empty">{{ t('nv.trip.none') }}</p>

    <div class="wrap after">
      <p>{{ t('nv.estimate') }}</p>
      <NextFoot />
    </div>
  </div>
</template>

<style scoped>
.trip-page {
  --ahead: #1d3d47;
  --sea-ink: #0f3542;
  --sea-fill: #3f8797;
  --sky: #dfe9ea;
  padding-top: calc(6px + env(safe-area-inset-top));
}
@media (prefers-color-scheme: dark) {
  .trip-page {
    --ahead: #1c343c;
    --sea-ink: #d6e6ea;
    --sea-fill: #255c6b;
    --sky: #18211f;
  }
}
.wrap {
  width: 100%;
  max-width: 1240px;
  margin: 0 auto;
  padding-left: max(18px, env(safe-area-inset-left));
  padding-right: max(18px, env(safe-area-inset-right));
}
.title {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px 16px;
  padding-top: 8px;
}
.title h1 {
  font-size: 1.35rem;
  font-weight: 600;
  letter-spacing: -0.02em;
}
.dir {
  display: flex;
  background: var(--lane);
  border-radius: 10px;
}
.dir button {
  min-height: 44px;
  padding: 0 11px;
  border: 0;
  border-radius: 10px;
  background: none;
  font-size: 0.92rem;
  white-space: nowrap;
  cursor: pointer;
}
.dir button[aria-pressed='true'] {
  background: var(--text-primary);
  color: var(--page);
  font-weight: 600;
}
.level {
  padding: 8px 0 14px;
}
.phase {
  margin-left: 8px;
  color: var(--tone-ink);
  font-weight: 600;
}

/* Out, the water between, home: one column on a phone, one line on a desk. */
.journey {
  display: grid;
  grid-template: 'out' auto 'outlist' auto 'sea' auto 'home' auto 'homelist' auto / minmax(0, 1fr);
}
.leg {
  background: var(--ahead);
  color: #fff;
}
.leg.out {
  grid-area: out;
}
.leg.home {
  grid-area: home;
}
.leg.open {
  background: var(--go);
}
.leg.gone {
  background: var(--stop);
}
.leg.passed {
  background: var(--lane);
  color: var(--text-secondary);
}
.leg-in {
  max-width: 1240px;
  margin: 0 auto;
  padding: 10px max(18px, env(safe-area-inset-right)) 18px max(18px, env(safe-area-inset-left));
}
.leg-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 44px;
}
.leg h2 {
  font-size: 1.05rem;
  font-weight: 600;
}
.change {
  min-height: 44px;
  padding: 0 16px;
  border: 1px solid rgba(255, 255, 255, 0.45);
  border-radius: 10px;
  background: none;
  font-weight: 600;
  cursor: pointer;
}
.when {
  display: flex;
  align-items: baseline;
  gap: 10px;
  font-size: 1.3rem;
  font-weight: 600;
}
.when strong {
  font-size: clamp(4rem, 20vw, 5.6rem);
  line-height: 0.98;
  letter-spacing: -0.05em;
  font-weight: 600;
}
.line {
  margin-top: 6px !important;
}
.passed .when {
  text-decoration: line-through;
}
.passed .when,
.passed .when strong {
  font-size: 1.3rem;
  letter-spacing: 0;
}
.when.no strong,
.gone .when strong {
  text-decoration: line-through;
  text-decoration-thickness: 5px;
}
.moved {
  margin-top: 10px !important;
}
.moved.earlier,
.moved.opensLater {
  padding: 8px 12px;
  background: #f3c969;
  color: #2b1e02;
  font-weight: 600;
}

.sea {
  grid-area: sea;
  position: relative;
  display: flex;
  flex-direction: column;
  background: var(--sky);
  color: var(--sea-ink);
}
.sea svg {
  display: block;
  order: 1;
  flex: 1 0 120px;
  width: 100%;
  min-height: 0;
}
.sea-days {
  position: relative;
  order: 2;
  height: 26px;
  background: var(--sea-fill);
  color: #fff;
  font-size: 0.82rem;
}
.sea-days:empty,
.sea-text:empty {
  display: none;
}
.sea-days span {
  position: absolute;
  padding-left: 5px;
  border-left: 1px solid rgba(255, 255, 255, 0.6);
  white-space: nowrap;
}
.ask {
  padding: 10px 0 !important;
  font-weight: 600;
}
.sea-text {
  padding: 12px max(18px, env(safe-area-inset-right)) 4px max(18px, env(safe-area-inset-left));
  font-weight: 500;
}
.sea .water {
  fill: var(--sea-fill);
}
.sea .bed {
  stroke: var(--sea-ink);
  stroke-width: 1.5;
  stroke-dasharray: 2 5;
}
.sea .road {
  stroke-width: 7;
}
.sea .road.go {
  stroke: var(--go-block);
}
.sea .road.late {
  stroke: var(--wait-block);
}
.sea .now {
  stroke: var(--text-primary);
  stroke-width: 2;
}

.choices {
  padding: 6px max(18px, env(safe-area-inset-right)) 14px max(18px, env(safe-area-inset-left));
  background: var(--surface);
}
.choices.out {
  grid-area: outlist;
}
.choices.home {
  grid-area: homelist;
}
.choice-day {
  display: grid;
  grid-template-columns: 5.6rem minmax(0, 1fr);
  align-items: center;
  gap: 10px;
  padding: 5px 0;
  border-bottom: 1px solid var(--border);
}
.choice-day p {
  font-size: 0.94rem;
  font-weight: 600;
  line-height: 1.25;
}
.choice-day p span {
  display: block;
  color: var(--text-secondary);
  font-size: 0.82rem;
  font-weight: 400;
}
.choice-day div {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.choice-day button {
  min-height: 44px;
  padding: 0 11px;
  border: 1px solid var(--border-strong);
  border-radius: 8px;
  background: none;
  color: var(--text-secondary);
  white-space: nowrap;
  cursor: pointer;
}
.choice-day button.light {
  color: var(--text-primary);
  font-weight: 600;
}
.choice-day button.chosen {
  border-color: var(--text-primary);
  background: var(--text-primary);
  color: var(--page);
}

.actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px 14px;
  padding-top: 18px;
}
.actions button {
  min-height: 50px;
  padding: 0 22px;
  border: 0;
  border-radius: 10px;
  font-weight: 600;
  cursor: pointer;
}
.actions .primary {
  flex: 1;
  background: var(--text-primary);
  color: var(--page);
}
.actions .quiet {
  background: var(--lane);
}
.actions p {
  flex-basis: 100%;
  color: var(--text-secondary);
  font-size: 0.9rem;
}
.empty {
  padding-block: 28px;
  font-size: 1.6rem;
  font-weight: 600;
  line-height: 1.2;
}
.after {
  display: grid;
  gap: 16px;
  padding-top: 28px;
  padding-bottom: calc(28px + env(safe-area-inset-bottom));
  color: var(--text-secondary);
  font-size: 0.88rem;
}

@media (min-width: 900px) {
  .title {
    padding-top: 16px;
  }
  .title h1 {
    font-size: 2.6rem;
  }
  .journey {
    /* The page margin, then a panel as wide as its time. */
    --side: calc(max(0px, (100vw - 1240px) / 2) + clamp(270px, 25vw, 330px));
    grid-template: 'out sea home' minmax(max(340px, 42vh), auto) 'outlist outlist homelist' auto / var(--side) minmax(0, 1fr) var(--side);
  }
  .leg-in {
    display: flex;
    flex-direction: column;
    height: 100%;
    padding: 16px 28px 26px;
  }
  .leg.out .leg-in {
    padding-left: max(18px, calc((100vw - 1240px) / 2 + 18px));
  }
  .leg.home .leg-in {
    padding-right: max(18px, calc((100vw - 1240px) / 2 + 18px));
  }
  .when {
    flex-direction: column;
    gap: 0;
    margin-top: clamp(20px, 5vh, 56px) !important;
    font-size: 1.5rem;
  }
  .when strong {
    font-size: clamp(4.4rem, 6.6vw, 6.2rem);
  }
  .sea-text {
    padding: 22px 28px 12px;
    font-size: 1.1rem;
  }
  .choices {
    padding: 16px 28px 20px max(18px, calc((100vw - 1240px) / 2 + 18px));
  }
  .choices.home {
    grid-column: 2 / -1;
    padding: 16px max(18px, calc((100vw - 1240px) / 2 + 18px)) 20px 28px;
  }
  .actions .primary {
    flex: none;
  }
  .actions p {
    flex: 1;
  }
}
</style>
