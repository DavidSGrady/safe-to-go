<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useCrossings, type Day } from '@/next/useCrossings'
import { useAnswer } from '@/next/useAnswer'
import { wallTime } from '@/next/clock'
import AnswerText from '@/next/AnswerText.vue'
import NextBar from '@/next/NextBar.vue'
import NextNotes from '@/next/NextNotes.vue'
import NextFoot from '@/next/NextFoot.vue'
import '@/next/messages'
import '@/next/next.css'

// Proposal /next-v6: the calendar everyone already has on their phone. A green
// block is a time you can set off; it says from when and until when.

const { t } = useI18n()
const model = useCrossings()
const { status, days, crossings, now, time } = model
const answer = useAnswer(model)

const HOURS = [3, 6, 9, 12, 15, 18, 21]
const hourMs = (h: number): number => wallTime(days.value[0].start, h)
const pct = (d: Day, ms: number): number => ((ms - d.start) / (d.end - d.start)) * 100

const columns = computed(() =>
  days.value.map((d) => ({
    day: d,
    now: d.offset === 0 ? pct(d, now.value) : null,
    blocks: crossings.value
      .filter((w) => w.start < d.end && w.deadline > Math.max(d.start, now.value))
      .map((w) => {
        const top = Math.max(0, pct(d, w.start))
        const bottom = Math.min(100, pct(d, w.deadline))
        // In the middle of a window, the green starts now: what has passed is no use.
        const current = d.offset === 0 && w.start < now.value && now.value < w.deadline
        const cut = current ? pct(d, now.value) : top
        return {
          key: w.start,
          top: cut,
          height: bottom - cut,
          from: current ? null : w.start >= d.start ? time(w.start) : null,
          to: !w.openEnded && w.deadline <= d.end ? time(w.deadline) : null,
          overnight: !w.openEnded && w.deadline > d.end,
          unsure: w.tideOnly,
          short: bottom - cut < 11,
        }
      }),
  })),
)
const anyUnsure = computed(() => crossings.value.some((w) => w.tideOnly))
</script>

<template>
  <div class="nv v6">
    <header class="hero" :class="{ can: answer?.can === true, no: answer?.can === false }">
      <div class="wrap">
        <p>{{ t('nv.road') }}</p>
        <AnswerText v-if="answer" class="answer" :answer="answer" />
      </div>
    </header>

    <main class="wrap">
      <NextBar class="gauges" :model="model" />
      <NextNotes :model="model" class="notes" />
      <section v-if="status">
        <h2>{{ t('nv.calendarTitle') }}</h2>
        <p class="lead">{{ t('nv.calendarSub') }}</p>
        <div class="cal" tabindex="0" role="region" :aria-label="t('nv.calendarTitle')">
          <div class="axis" aria-hidden="true">
            <div class="axis-in"><span v-for="h in HOURS.filter((x) => Math.abs(hourMs(x) - now) > 50 * 60_000)" :key="h" :style="{ top: (h / 24) * 100 + '%' }">{{ time(hourMs(h)) }}</span><b :style="{ top: columns[0].now + '%' }">{{ t('nv.now') }}</b></div>
          </div>
          <article v-for="c in columns" :key="c.day.offset" class="col" :class="{ today: c.day.offset === 0 }">
            <h3>{{ c.day.name }}<span>{{ c.day.date }}</span></h3>
            <div class="body">
              <p v-if="!c.blocks.length" class="nothing">{{ t('nv.none') }}</p>
              <p
                v-for="b in c.blocks"
                :key="b.key"
                class="block"
                :class="{ unsure: b.unsure, short: b.short }"
                :style="{ top: b.top + '%', height: b.height + '%' }"
              >
                <span v-if="b.from">{{ t('nv.from', { time: b.from }) }}</span>
                <i v-if="b.unsure && !b.short">{{ t('nv.unsure') }}</i>
                <span v-if="b.to" class="to">{{ t('nv.by', { time: b.to }) }}</span>
                <span v-else-if="b.overnight" class="to">{{ t('nv.overnight') }}</span>
              </p>
              <p v-if="c.now !== null" class="now" :style="{ top: c.now + '%' }"></p>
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
  padding: calc(16px + env(safe-area-inset-top)) 0 22px;
  background: var(--grid);
}
.hero.can {
  background: var(--go);
  color: #fff;
}
.hero.no {
  background: var(--no);
  color: #fff;
}
.hero :deep(.badge) {
  padding: 0;
  background: none;
}
.answer {
  --answer-size: clamp(2.4rem, 11.4vw, 4.6rem);
  padding-top: 14px;
}
.notes {
  margin-top: 16px;
}
h2 {
  padding-top: 18px;
  font-size: 1.4rem;
  font-weight: 600;
  letter-spacing: -0.02em !important;
}
.lead {
  padding: 2px 0 16px;
  color: var(--ink-soft);
}
.gauges {
  padding: 6px 0;
  border-bottom: 1px solid var(--border);
}
.cal {
  --axis: 46px;
  display: flex;
  margin: 0 -20px;
  padding: 0 20px 0 0;
  overflow-x: auto;
  scroll-snap-type: x proximity;
  scroll-padding-left: calc(var(--axis) + 12px);
  scrollbar-width: none;
}
.cal::-webkit-scrollbar {
  display: none;
}
.axis {
  position: sticky;
  left: 0;
  z-index: 3;
  flex: 0 0 calc(var(--axis) + 12px);
  padding-top: 52px;
  background: var(--page);
}
.axis-in {
  position: relative;
  height: var(--tall);
}
.axis span {
  position: absolute;
  right: 8px;
  transform: translateY(-50%);
  color: var(--ink-soft);
  font-size: 0.8rem;
}
.v6 {
  --tall: 432px;
}
.col {
  /* Two days and the edge of a third, so it's plain there is more. */
  flex: 0 0 calc((100% - var(--axis) - 12px) / 2.4);
  min-width: 118px;
  scroll-snap-align: start;
}
h3 {
  height: 52px;
  padding-left: 6px;
  font-size: 1.02rem;
  font-weight: 600;
  line-height: 1.25;
}
h3 span {
  display: block;
  color: var(--ink-soft);
  font-size: 0.88rem;
  font-weight: 400;
}
.body {
  position: relative;
  height: var(--tall);
  border-left: 1px solid var(--border);
  border-bottom: 1px solid var(--border);
  background: repeating-linear-gradient(var(--border) 0 1px, transparent 1px calc(var(--tall) / 8));
}
.block {
  position: absolute;
  inset-inline: 3px 4px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  padding: 7px 9px;
  border-radius: 8px;
  overflow: hidden;
  min-height: 26px;
  background: var(--go);
  color: #fff;
  font-size: 0.98rem;
  font-weight: 600;
  line-height: 1.2;
}
.block .to {
  margin-top: auto;
}
.block i {
  font-style: normal;
  font-weight: 400;
}
.block.short {
  flex-direction: row;
  padding: 2px 9px;
  font-size: 0.82rem;
}
.block.unsure {
  border: 1.5px dashed var(--ink-soft);
  background: var(--page);
  color: var(--ink-soft);
}
.now {
  position: absolute;
  inset-inline: 0;
  z-index: 2;
  border-top: 2px solid var(--text-primary);
}
.axis b {
  position: absolute;
  right: 0;
  transform: translateY(-50%);
  padding: 1px 8px;
  border-radius: 99px;
  background: var(--text-primary);
  color: var(--page);
  font-size: 0.82rem;
  font-weight: 600;
}
.nothing {
  padding: 14px 8px;
  color: var(--ink-soft);
}
.small {
  padding-top: 16px;
  color: var(--ink-soft);
  font-size: 0.9rem;
  max-width: 70ch;
}
.foot {
  padding: 24px 0 calc(28px + env(safe-area-inset-bottom));
}
@media (min-width: 800px) {
  .v6 {
    --tall: 480px;
  }
  .cal {
    margin: 0 0 0 -12px;
    padding: 0;
  }
  .col {
    flex: 1 1 0;
    min-width: 0;
  }
  .answer {
    padding-top: 20px;
  }
}
</style>
