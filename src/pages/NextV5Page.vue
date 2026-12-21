<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useCrossings, type Day } from '@/next/useCrossings'
import { useAnswer } from '@/next/useAnswer'
import { rememberFrontPageDay } from '@/next/frontPageDay'
import { wallTime } from '@/next/clock'
import AnswerText from '@/next/AnswerText.vue'
import RoadScene from '@/next/RoadScene.vue'
import NextBar from '@/next/NextBar.vue'
import NextNotes from '@/next/NextNotes.vue'
import NextFoot from '@/next/NextFoot.vue'
import '@/next/messages'
import '@/next/next.css'

// Proposal /next-v5: one sentence, one picture, then the times you can drive,
// written the way a flight or train is: earliest, a line, latest.

const { t } = useI18n()
const model = useCrossings()
const { status, live, days, crossings, limit, levelAt, now, stationId, time, signed, dayName } = model
const answer = useAnswer(model)

const night = computed(() => {
  const d = days.value[0]
  return now.value < d.rise || now.value > d.set
})

const list = computed(() =>
  days.value.map((d) => ({
    day: d,
    // Neap tides can stay under the limit for days: then the whole day is open.
    allDay: crossings.value.some((w) => w.start <= Math.max(d.start, now.value) && (w.openEnded || w.deadline > d.end + 12 * 3_600_000)),
    trips: crossings.value
      .filter((w) => (w.start >= d.start || d.offset === 0) && w.start < d.end && w.deadline > now.value)
      .map((w) => {
        const open = w.start <= now.value && live.value?.phase === 'go'
        return {
          key: w.start,
          from: open ? t('nv.now') : time(w.start),
          to: w.openEnded ? '…' : time(w.deadline),
          nextDay: !w.openEnded && w.deadline >= d.end ? dayName(w.deadline).toLocaleLowerCase() : '',
          unsure: w.tideOnly,
        }
      }),
  })),
)
const anyUnsure = computed(() => list.value.some((d) => d.trips.some((x) => x.unsure)))

const openDay = ref<number | null>(null)
/** The day's level every hour, coloured by the same limit as everything else. */
function hoursFor(d: Day) {
  const rows = []
  for (let h = 0; h < 24; h++) {
    const ms = wallTime(d.start, h)
    const v = levelAt(ms)
    if (v === null) continue
    const can = crossings.value.some((w) => ms >= w.start && ms <= w.deadline) && Math.round(v) <= limit.value
    rows.push({ ms, v, can, w: Math.min(100, Math.max(2, ((v + 100) / 300) * 100)) })
  }
  return rows
}
</script>

<template>
  <div class="nv v5">
    <header class="hero" :class="{ night }">
      <p class="wrap road">{{ t('nv.road') }}</p>
      <div class="wrap words"><AnswerText v-if="answer" :answer="answer" /></div>
      <RoadScene class="scene" :level="live?.level ?? null" :limit="limit" :can="answer?.can ?? null" :night="night" />
    </header>

    <main class="wrap">
      <NextBar class="gauges" :model="model" />
      <NextNotes :model="model" class="notes" />
      <section v-if="status" class="list">
        <h2>{{ t('nv.listTitle') }}</h2>
        <div class="days">
          <article v-for="d in list" :key="d.day.offset" class="day">
            <div class="head">
              <h3>{{ d.day.name }} <span>{{ d.day.date }}</span></h3>
              <button type="button" class="more" :aria-expanded="openDay === d.day.offset" @click="openDay = openDay === d.day.offset ? null : d.day.offset">
                {{ t('nv.showLevels') }}
                <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6l4 4 4-4" /></svg>
              </button>
            </div>
            <p v-if="d.allDay" class="allday">{{ t('nv.allDay') }}</p>
            <p v-else-if="!d.trips.length" class="nothing">{{ t('nv.none') }}</p>
            <template v-else>
              <div class="cols" aria-hidden="true"><span>{{ t('nv.colFrom') }}</span><span>{{ t('nv.colTo') }}</span></div>
              <p v-for="x in d.trips" :key="x.key" class="trip">
                <span class="visually-hidden">{{ t('nv.colFrom') }} </span><b>{{ x.from }}</b>
                <span class="line" :class="{ unsure: x.unsure }"><i v-if="x.unsure">{{ t('nv.unsure') }}</i></span>
                <span class="visually-hidden">{{ t('nv.colTo') }} </span><b>{{ x.to }}<small v-if="x.nextDay">{{ x.nextDay }}</small></b>
              </p>
            </template>
            <div v-if="openDay === d.day.offset" class="hours">
              <p v-for="h in hoursFor(d.day)" :key="h.ms" :class="{ can: h.can }">
                <span>{{ time(h.ms) }}</span><span class="bar"><i :style="{ width: h.w + '%' }"></i></span><span class="cm">{{ signed(h.v) }} cm</span>
              </p>
              <RouterLink to="/" @click="rememberFrontPageDay(stationId, d.day.offset)">{{ t('nv.allLevels') }}</RouterLink>
            </div>
          </article>
        </div>
        <p class="small">{{ t('nv.estimate') }} <template v-if="anyUnsure">{{ t('nv.unsureNote') }}</template></p>
      </section>
      <NextFoot class="foot" />
    </main>
  </div>
</template>

<style scoped>
.wrap {
  width: 100%;
  max-width: 1160px;
  margin: 0 auto;
  padding-left: max(20px, env(safe-area-inset-left));
  padding-right: max(20px, env(safe-area-inset-right));
}
.hero {
  position: relative;
  display: flex;
  flex-direction: column;
  min-height: 356px;
  padding-top: calc(16px + env(safe-area-inset-top));
  overflow: hidden;
  background: linear-gradient(#d3e8ee, #f3efe1 72%);
  color: #12262c;
}
.hero.night {
  background: linear-gradient(#0c1c28, #1d3f50 76%);
  color: #f2f6f5;
}
.road,
.words {
  position: relative;
  z-index: 1;
}
.words {
  flex: 1;
  padding-top: 18px;
}
.scene {
  flex: none;
  height: 158px;
  margin-top: -6px;
}
.gauges {
  padding: 6px 0;
  border-bottom: 1px solid var(--border);
}
.notes {
  margin-top: 16px;
}
.list {
  padding-top: 20px;
}
h2 {
  font-size: 1.5rem;
  font-weight: 600;
  letter-spacing: -0.02em !important;
}
.day {
  padding: 6px 0 12px;
  border-bottom: 1px solid var(--border);
}
.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
h3 {
  font-size: 1.06rem;
  font-weight: 600;
}
h3 span {
  color: var(--ink-soft);
  font-weight: 400;
}
.cols {
  display: flex;
  justify-content: space-between;
  color: var(--ink-soft);
  font-size: 0.86rem;
}
/* The headings hold for every day below, so they are said once. */
.day:not(:first-child) .cols {
  display: none;
}
.trip {
  display: grid;
  grid-template-columns: 4.7rem minmax(0, 1fr) auto;
  align-items: center;
  gap: 14px;
  padding: 2px 0;
}
.trip b {
  position: relative;
  min-width: 4.2rem;
  font-size: 1.75rem;
  font-weight: 600;
  line-height: 1.35;
  letter-spacing: -0.03em;
}
.trip b:last-child {
  text-align: right;
}
.trip small {
  display: block;
  margin-top: -6px;
  color: var(--ink-soft);
  font-size: 0.82rem;
  font-weight: 400;
  letter-spacing: 0;
}
.line {
  display: flex;
  justify-content: center;
  height: 3px;
  border-radius: 2px;
  background: var(--go-ink);
}
.line.unsure {
  background: repeating-linear-gradient(90deg, var(--ink-soft) 0 7px, transparent 7px 13px);
}
.line i {
  align-self: center;
  padding: 0 9px;
  background: var(--page);
  color: var(--ink-soft);
  font-size: 0.86rem;
  font-style: normal;
}
.allday {
  color: var(--go-ink);
  font-size: 1.75rem;
  font-weight: 600;
  line-height: 1.35;
  letter-spacing: -0.03em;
}
.nothing {
  padding: 8px 0;
  color: var(--ink-soft);
}
.more {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 44px;
  padding: 0;
  border: 0;
  background: none;
  color: var(--ink-soft);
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
.hours {
  padding-bottom: 14px;
}
.hours p {
  display: grid;
  grid-template-columns: 3rem minmax(0, 1fr) 4.4rem;
  align-items: center;
  gap: 10px;
  padding: 3px 0;
  color: var(--ink-soft);
  font-size: 0.94rem;
}
.hours .can {
  color: var(--text-primary);
}
.bar {
  height: 10px;
  border-radius: 5px;
  background: var(--grid);
  overflow: hidden;
}
.bar i {
  display: block;
  height: 100%;
  background: var(--no);
}
.can .bar i {
  background: var(--go);
}
.cm {
  text-align: right;
}
.hours a {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  color: var(--text-primary);
}
.small {
  padding-top: 16px;
  color: var(--ink-soft);
  font-size: 0.9rem;
  max-width: 70ch;
}
.foot {
  padding: 30px 0 calc(28px + env(safe-area-inset-bottom));
}
@media (min-width: 800px) {
  .hero {
    min-height: 0;
  }
  .words {
    --answer-size: 5.4rem;
    padding-top: 26px;
  }
  .scene {
    height: clamp(190px, 17vw, 270px);
    margin-top: -10px;
  }
  .days {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    align-items: start;
    gap: 14px 64px;
  }
  .day {
    border: 0;
  }
  .day:nth-child(-n + 3) .cols {
    display: flex;
  }
  .list {
    padding-top: 34px;
  }
}
</style>
