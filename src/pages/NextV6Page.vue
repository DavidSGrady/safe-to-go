<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useCrossings, type Day } from '@/next/useCrossings'
import { useLevels } from '@/next/useLevels'
import { useAnswer } from '@/next/useAnswer'
import { usePlan } from '@/next/usePlan'
import { wallTime } from '@/next/clock'
import { recordUse } from '@/lib/analytics'
import { dayUse } from '@/lib/uses'
import AnswerText from '@/next/AnswerText.vue'
import DayLevels from '@/next/DayLevels.vue'
import DaySheet from '@/next/DaySheet.vue'
import NextBar from '@/next/NextBar.vue'
import NextNotes from '@/next/NextNotes.vue'
import NextFoot from '@/next/NextFoot.vue'
import { isApp } from '@/lib/supabase'
import { useStatusBar } from '@/lib/statusBar'
import { dark } from '@/lib/theme'
import '@/next/messages'
import '@/next/next.css'

// `calendar` in the Design menu, and /next-v6: the calendar everyone already has on their phone. A green
// block is a time you can set off; it says from when and until when.

const { t } = useI18n()
const model = useCrossings()
const { status, ruleText, live, days, now, time, signed, dayLabel, stationId } = model
const answer = useAnswer(model)

// In the phone app the clock and battery sit on the band of colour at the top.
const hero = ref<HTMLElement | null>(null)
const coloured = computed(() => typeof answer.value?.can === 'boolean' || dark.value)
if (isApp) useStatusBar(hero, coloured)

const HOURS = [3, 6, 9, 12, 15, 18, 21]
const hourMs = (h: number): number => wallTime(days.value[0].start, h)
/** Down the page by the clock on the wall, so a 23 or 25 hour day still fits the hours on the left. */
function pct(d: Day, ms: number): number {
  const skipped = 24 * 3_600_000 - (d.end - d.start)
  const since = ms - d.start
  return ((since + (since > 2.5 * 3_600_000 ? skipped : 0)) / (24 * 3_600_000)) * 100
}

const phaseIsGo = computed(() => live.value?.phase === 'go')
const { plan, anyUnsure } = usePlan(model)
const levels = useLevels(model)

/** What was tapped: a day, and the green block if it was one. */
const opened = ref<{ offset: number; key: number | null } | null>(null)
function openDay(offset: number, key: number | null = null): void {
  recordUse(dayUse(offset))
  opened.value = { offset, key }
}

/** Today's last departures, with the level at each. */
const departures = computed(() =>
  plan.value[0].slots.filter((s) => s.to && !s.toDay).map((s) => ({ at: s.to!, cm: s.toLevel })),
)

const columns = computed(() =>
  plan.value.map((d, i) => ({
    ...d,
    // High water, written where the calendar is empty because of it.
    close: levels.byDay.value[i].tides.some((tide) => tide.close && tide.t > now.value),
    highs: levels.byDay.value[i].tides
      .filter((tide) => tide.high && tide.t > now.value && !d.slots.some((s) => tide.t > s.start - 1_800_000 && tide.t < s.end + 3_600_000))
      .map((tide) => ({ ...tide, top: pct(d.day, tide.t) })),
    now: d.day.offset === 0 ? pct(d.day, now.value) : null,
    blocks: d.slots.map((s, n) => {
      const top = pct(d.day, s.start)
      const height = pct(d.day, s.end) - top
      // "Now" has its own mark; the block needn't repeat it.
      const from = s.start === now.value && phaseIsGo.value ? null : s.from
      const next = d.slots[n + 1]
      const lines = [from && !s.allDay, s.to, s.toDay, s.allDay].filter(Boolean).length
      const room = (n: number) => height >= 3.6 + n * 5
      return {
        ...s,
        from,
        top,
        height,
        // A block is as tall as the time it stands for. Too low for its words: they go beside it.
        outside: !room(lines),
        crowded: !!next && pct(d.day, next.start) - top - height < 7,
        // The dashes say it too, so the word gives way first.
        tag: s.unsure && room(lines + 1),
        above: top > 12 && (top + height > 88 || (!!next && pct(d.day, next.start) - top - height < 7)),
      }
    }),
  })),
)
</script>

<template>
  <div class="nv v6">
    <header ref="hero" class="hero" :class="{ can: answer?.can === true, no: answer?.can === false }">
      <div class="wrap">
        <div class="road beside-menu"><p>{{ t('nv.road') }}</p></div>
        <AnswerText v-if="answer" class="answer" :answer="answer" />
      </div>
    </header>

    <div v-if="isApp" class="under-clock" aria-hidden="true"></div>
    <main class="wrap">
      <NextBar class="gauges" :model="model" />
      <NextNotes :model="model" class="notes" />
      <section v-if="status">
        <h2>{{ t('nv.calendarTitle') }}</h2>
        <p class="lead">{{ t('nv.calendarSub') }} {{ t('nv.tapDay') }}</p>
        <div class="cal" :class="{ tall: columns.some((c) => c.close) }" tabindex="0" role="region" :aria-label="t('nv.calendarTitle')">
          <div class="axis" aria-hidden="true">
            <div class="axis-in"><span v-for="h in HOURS" :key="h" :style="{ top: (h / 24) * 100 + '%' }">{{ time(hourMs(h)) }}</span></div>
          </div>
          <article v-for="c in columns" :key="c.day.offset" class="col" :class="{ today: c.day.offset === 0 }" @click="openDay(c.day.offset)">
            <h3><button type="button" aria-haspopup="dialog">{{ c.day.name }}<br /><span>{{ c.day.date }}</span><template v-if="c.close"><br /><span>{{ t('nv.closeShort') }}</span></template></button></h3>
            <div class="body">
              <p v-if="!c.blocks.length" class="nothing">{{ t(c.empty) }}</p>
              <button
                v-for="b in c.blocks"
                :key="b.key"
                type="button"
                aria-haspopup="dialog"
                class="block"
                :class="{ unsure: b.unsure, outside: b.outside, above: b.above }"
                :style="{ top: b.top + '%', height: b.height + '%' }"
                @click.stop="openDay(c.day.offset, b.key)"
              >
                <span class="text">
                  <span class="visually-hidden">{{ c.day.name }}</span>
                  <svg v-if="!b.outside" viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3.5L10.5 8 6 12.5" /></svg>
                  <span v-if="b.allDay">{{ t('nv.allDay') }}</span>
                  <span v-else-if="b.from"><template v-if="b.start !== now">{{ `${t('nv.from')} ` }}</template><b>{{ b.from }}</b></span>
                  <i v-if="b.tag">{{ t('nv.unsure') }}</i>
                  <span v-else-if="b.unsure" class="visually-hidden">{{ t('nv.unsure') }}</span>
                  <span v-if="b.to && !(b.repeat && b.outside && b.crowded)" class="to">{{ t('nv.by') }} <b>{{ b.to }}</b><template v-if="b.toDay"><br />{{ b.toDay }}</template></span>
                </span>
              </button>
              <p v-for="h in c.highs" :key="h.t" class="high" :style="{ top: h.top + '%' }">{{ t('nv.highest', { cm: signed(h.v) }) }}</p>
              <p v-if="c.now !== null" class="now" :style="{ top: c.now + '%' }"><span :class="{ under: c.now < 5 }">{{ t('nv.now') }}</span></p>
            </div>
          </article>
        </div>
        <div class="detail">
          <h2>{{ t('nv.levelsFor', { day: dayLabel(columns[0].day.start) }) }}</h2>
          <DayLevels :model="model" :levels="levels" :offset="0" explain :departures="departures" />
        </div>
        <p class="small">{{ t('nv.estimate') }} {{ ruleText }} <template v-if="anyUnsure">{{ t('nv.unsureNote') }}</template></p>
        <DaySheet
          v-if="opened"
          :model="model"
          :levels="levels"
          :plan="plan"
          :offset="opened.offset"
          :picked="opened.key"
          @close="opened = null"
          @go="(offset) => openDay(offset)"
        />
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
  padding-left: max(20px, env(safe-area-inset-left));
  padding-right: max(20px, env(safe-area-inset-right));
}
.hero {
  padding: calc(16px + max(var(--safe-area-inset-top, 0px), env(safe-area-inset-top, 0px))) 0 22px;
  background: var(--grid);
}
.road {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.under-clock {
  position: sticky;
  z-index: 4;
  top: 0;
  height: max(var(--safe-area-inset-top, 0px), env(safe-area-inset-top, 0px));
  margin-top: calc(-1 * max(var(--safe-area-inset-top, 0px), env(safe-area-inset-top, 0px)));
  background: var(--page);
}
.hero {
  position: relative;
  z-index: 5;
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
  --axis: 2.9rem;
  --head: 3.25rem;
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
  padding-top: var(--head);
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
  --tall: 27rem;
}
.cal.tall {
  --head: 4.4rem;
}
.col {
  cursor: pointer;
  /* Two days and the edge of a third, so it's plain there is more. */
  flex: 0 0 calc((100% - var(--axis) - 12px) / 2.4);
  min-width: 7.4rem;
  scroll-snap-align: start;
}
h3 {
  height: var(--head);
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
  left: 3px;
  width: calc(100% - 7px);
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: var(--go);
  color: #fff;
  font: inherit;
  font-size: 0.88rem;
  line-height: 1.2;
  text-align: left;
  cursor: pointer;
}
.block:active {
  filter: brightness(1.2);
}
.block svg {
  position: absolute;
  top: 9px;
  right: 5px;
  width: 16px;
  height: 16px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.text {
  display: flex;
  flex-direction: column;
  height: 100%;
  padding: 7px 9px;
}
.block.outside {
  border-radius: 3px;
}
.outside .text {
  position: absolute;
  top: calc(100% + 2px);
  height: auto;
  padding: 3px 7px;
  background: var(--page);
  color: var(--text-primary);
}
.outside.above .text {
  top: auto;
  bottom: calc(100% + 2px);
}
.block b {
  font-size: 1.12rem;
  font-weight: 600;
  letter-spacing: -0.01em;
}
.block .to {
  margin-top: auto;
}
.block i {
  font-style: normal;
  font-weight: 400;
}
.block.unsure {
  border: 1.5px dashed var(--go-ink);
  background: color-mix(in srgb, var(--go) 9%, var(--page));
  color: var(--go-ink);
}
.now {
  position: absolute;
  inset-inline: 0;
  z-index: 2;
  border-top: 2px solid var(--text-primary);
}
.now span {
  position: absolute;
  right: 0;
  bottom: 0;
  padding: 1px 8px;
  border-radius: 6px 6px 0 0;
  background: var(--text-primary);
  color: var(--page);
  font-size: 0.82rem;
  font-weight: 600;
}
.now .under {
  bottom: auto;
  top: 0;
  border-radius: 0 0 6px 6px;
}
.high {
  position: absolute;
  inset-inline: 0;
  transform: translateY(-50%);
  color: var(--ink-soft);
  font-size: 0.88rem;
  text-align: center;
}
h3 button {
  display: block;
  width: 100%;
  min-height: 44px;
  padding: 0;
  border: 0;
  background: none;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
/* The breaks between them are written out. */
h3 button span {
  display: inline-block;
}
.detail {
  max-width: 720px;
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
  padding: 24px 0 calc(28px + max(var(--safe-area-inset-bottom, 0px), env(safe-area-inset-bottom, 0px)));
}
@media (prefers-color-scheme: dark) {
  /* A full band of these at night should not light up the car. */
  .hero.can {
    background: #14573a;
  }
  .hero.no {
    background: #7a2b23;
  }
}
@media (max-width: 799px) {
  /* Room at the end, so the last two days can line up with the hours. */
  .cal::after {
    content: '';
    flex: 0 0 calc((100% - var(--axis) - 12px) / 6);
  }
}
@media (min-width: 800px) {
  .v6 {
    --tall: 31.25rem;
  }
  .block b {
    font-size: 1.3rem;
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
