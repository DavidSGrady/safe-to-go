<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { isApp } from '@/lib/supabase'
import { useStatusBar } from '@/lib/statusBar'
import { useCrossings } from '@/next/useCrossings'
import { useAnswer } from '@/next/useAnswer'
import { usePlan } from '@/next/usePlan'
import { useLevels } from '@/next/useLevels'
import AnswerText from '@/next/AnswerText.vue'
import RoadScene from '@/next/RoadScene.vue'
import DayLevels from '@/next/DayLevels.vue'
import NextBar from '@/next/NextBar.vue'
import NextNotes from '@/next/NextNotes.vue'
import NextFoot from '@/next/NextFoot.vue'
import DesignMenu from '@/components/DesignMenu.vue'
import '@/next/messages'
import '@/next/next.css'

// `short` in the Design menu, and /next-v5: one sentence, one picture, then the times you can drive,
// written the way a flight or train is: earliest, a line, latest.

const { t } = useI18n()
const model = useCrossings()
const { status, live, days, ruleText, limit, now, stationId, time } = model
const answer = useAnswer(model)

const night = computed(() => {
  const d = days.value[0]
  return now.value < d.rise || now.value > d.set
})
// In the phone app the clock and battery sit on the sky, whatever the phone's own theme.
const hero = ref<HTMLElement | null>(null)
if (isApp) useStatusBar(hero, night)

const { plan, anyUnsure } = usePlan(model)
/** What carries over from the day before is already in the list there. */
const list = computed(() => plan.value.map((d) => ({ ...d, slots: d.slots.filter((s) => !s.repeat) })))
/** The column headings are written once, over the first day that has times. */
const firstWithTimes = computed(() => list.value.find((d) => d.slots.some((s) => !s.allDay))?.day.offset)

const levels = useLevels(model)
</script>

<template>
  <div class="nv v5">
    <header ref="hero" class="hero" :class="{ night }">
      <div class="wrap road" :class="{ 'beside-menu': isApp }"><p>{{ t('nv.road') }}</p><DesignMenu v-if="!isApp" /></div>
      <div class="wrap words"><AnswerText v-if="answer" :answer="answer" /></div>
      <!-- No level, no picture: a dry road would be a guess. -->
      <RoadScene v-if="live && live.level !== null" class="scene" :level="live.level" :limit="limit" :can="answer?.can ?? null" :night="night" />
    </header>

    <!-- Keeps the page from running under the phone's clock once the sky has scrolled away. -->
    <div v-if="isApp" class="under-clock" aria-hidden="true"></div>
    <main class="wrap">
      <NextBar class="gauges" :model="model" />
      <NextNotes :model="model" class="notes" />
      <section v-if="status" class="list">
        <h2>{{ t('nv.listTitle') }}</h2>
        <div class="days">
          <article v-for="d in list" :key="d.day.offset" class="day">
            <h3>{{ d.day.name }} <span>{{ d.day.date }}</span></h3>
            <p v-if="!d.slots.length" class="nothing">{{ t(d.empty) }}</p>
            <div v-if="d.slots.some((x) => !x.allDay)" class="cols" :class="{ first: d.day.offset === firstWithTimes }" aria-hidden="true"><span>{{ t('nv.colFrom') }}</span><span>{{ t('nv.colTo') }}</span></div>
            <template v-for="x in d.slots" :key="x.key">
              <p v-if="x.allDay" class="allday">{{ t('nv.allDay') }} <span v-if="x.unsure">{{ t('nv.unsure') }}</span></p>
              <p v-else class="trip" :class="{ over: x.to }">
                <span class="visually-hidden">{{ t('nv.colFrom') }} </span><b>{{ x.from ?? time(x.start) }}</b>
                <span class="line" :class="{ unsure: x.unsure }"><i v-if="x.unsure">{{ t('nv.unsure') }}</i></span>
                <span class="visually-hidden">{{ t('nv.colTo') }} </span><b v-if="x.to">{{ x.to }}<small>{{ x.toDay ? `${x.toDay}, ` : '' }}{{ t('nv.at', { cm: x.toLevel }) }}</small></b><span v-else class="nothing">{{ t('nv.unknownEnd') }}</span>
              </p>
            </template>
            <DayLevels :model="model" :levels="levels" :offset="d.day.offset" :explain="d.day.offset === 0" />
          </article>
        </div>
        <p class="small">{{ t('nv.estimate') }} {{ ruleText }} <template v-if="anyUnsure">{{ t('nv.unsureNote') }}</template></p>
      </section>
      <NextFoot :station-id="stationId" class="foot" />
    </main>
  </div>
</template>

<style scoped>
.wrap {
  width: 100%;
  max-width: 1160px;
  margin: 0 auto;
  padding-left: max(20px, max(var(--safe-area-inset-left, 0px), env(safe-area-inset-left, 0px)));
  padding-right: max(20px, max(var(--safe-area-inset-right, 0px), env(safe-area-inset-right, 0px)));
}
.hero {
  position: relative;
  z-index: 2;
  display: flex;
  flex-direction: column;
  min-height: 356px;
  padding-top: calc(16px + max(var(--safe-area-inset-top, 0px), env(safe-area-inset-top, 0px)));
  background: linear-gradient(#d3e8ee, #f3efe1 72%);
  color: #12262c;
}
.hero.night {
  background: linear-gradient(#0c1c28, #2b5364 76%);
  color: #f2f6f5;
}
.under-clock {
  position: sticky;
  z-index: 1;
  top: 0;
  height: max(var(--safe-area-inset-top, 0px), env(safe-area-inset-top, 0px));
  margin-top: calc(-1 * max(var(--safe-area-inset-top, 0px), env(safe-area-inset-top, 0px)));
  background: var(--page);
}
.under-clock ~ main {
  position: relative;
}
.road,
.words {
  position: relative;
  z-index: 1;
}
.road {
  z-index: 3;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.words {
  flex: 1;
  padding-top: 18px;
}
.scene {
  flex: none;
  height: 180px;
  overflow: hidden;
  margin-top: -22px;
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
  padding: 8px 0 16px;
  border-bottom: 1px solid var(--border);
}
h3 {
  padding: 10px 0 8px;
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
.cols:not(.first) {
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
.trip.over {
  padding-bottom: 18px;
}
.trip b:last-child {
  text-align: right;
}
.trip small {
  position: absolute;
  top: calc(100% - 4px);
  right: 0;
  color: var(--ink-soft);
  font-size: 0.86rem;
  font-weight: 400;
  letter-spacing: 0;
  white-space: nowrap;
}
.line {
  display: flex;
  justify-content: center;
  height: 3px;
  border-radius: 2px;
  background: var(--go-ink);
}
.line.unsure {
  background: repeating-linear-gradient(90deg, var(--go-ink) 0 7px, transparent 7px 13px);
}
.line i {
  align-self: center;
  padding: 0 9px;
  background: var(--page);
  color: var(--ink-soft);
  font-size: 0.86rem;
  font-style: normal;
}
.allday span {
  color: var(--ink-soft);
  font-size: 0.86rem;
  font-weight: 400;
  letter-spacing: 0;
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
.small {
  padding-top: 16px;
  color: var(--ink-soft);
  font-size: 0.9rem;
  max-width: 70ch;
}
.foot {
  padding: 30px 0 calc(28px + max(var(--safe-area-inset-bottom, 0px), env(safe-area-inset-bottom, 0px)));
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
    height: clamp(170px, 15.5vw, 300px);
    margin-top: -14px;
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
  .day:nth-child(-n + 3) .cols,
  .cols.first {
    display: flex;
  }
  .list {
    padding-top: 34px;
  }
}
</style>
