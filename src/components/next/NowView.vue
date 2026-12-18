<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { fmtTime } from '@/lib/format'
import type { Reading, SafetyRules, StatusResult } from '@/lib/types'
import StatusHero from '@/components/StatusHero.vue'
import WindowsList from '@/components/WindowsList.vue'
import FirstVisitNotice from '@/components/FirstVisitNotice.vue'

// Prototype "Now" view: the live cm reading first (what islanders check many
// times a day), a 12-hour curve with the windows drawn on it, then the
// existing verdict + window list unchanged.
const props = defineProps<{
  status: StatusResult
  rules: SafetyRules
  readings: Reading[]
  now: number
  stationName: string
}>()
const emit = defineEmits<{ 'open-week': [] }>()

const { t, locale } = useI18n()

const level = computed(() =>
  props.status.currentLevelCm === null ? null : Math.round(props.status.currentLevelCm),
)
const signed = (v: number) => `${v > 0 ? '+' : ''}${v}`

const measuredTxt = computed(() => {
  const s = props.status
  if (s.lastObservedAt === null || !s.dataFresh) return t('next.now.forecastNow', { station: props.stationName })
  return t('next.now.measuredAt', { time: fmtTime(s.lastObservedAt, locale.value), station: props.stationName })
})

// --- 12-hour curve: 3 h back (measured), 9 h ahead (forecast). ---
const BACK_MS = 3 * 60 * 60_000
const AHEAD_MS = 9 * 60 * 60_000
const STEP_MS = 10 * 60_000
const W = 340
const H = 120
const PAD_B = 18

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

const curve = computed(() => {
  const from = props.now - BACK_MS
  const to = props.now + AHEAD_MS
  const pts: Array<{ t: number; v: number; obs: boolean }> = []
  for (let t = from; t <= to; t += STEP_MS) {
    const o = t <= props.now ? sampleObserved(t) : null
    const v = o ?? props.status.levelAt(t)
    if (v !== null) pts.push({ t, v, obs: o !== null })
  }
  const road = props.rules.cautionMaxCm
  const vals = [road, ...pts.map((p) => p.v)]
  const lo = Math.min(...vals) - 10
  const hi = Math.max(...vals) + 10
  const x = (t: number) => ((t - from) / (to - from)) * W
  const y = (v: number) => (H - PAD_B) * (1 - (v - lo) / (hi - lo || 1))
  const path = (list: typeof pts) => list.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join('')
  const obsPts = pts.filter((p) => p.obs)
  const fcPts = pts.filter((p) => !p.obs || p.t === obsPts[obsPts.length - 1]?.t)
  const bands = props.status.windows
    .filter((w) => w.end > from && w.start < to)
    .flatMap((w) => {
      const greenEnd = Math.min(w.deadline, w.end)
      const out = []
      if (greenEnd > w.start)
        out.push({ kind: 'safe', x: x(Math.max(w.start, from)), w: x(Math.min(greenEnd, to)) - x(Math.max(w.start, from)) })
      if (w.end > greenEnd)
        out.push({ kind: 'caution', x: x(Math.max(greenEnd, from)), w: x(Math.min(w.end, to)) - x(Math.max(greenEnd, from)) })
      return out.filter((b) => b.w > 0)
    })
  const ticks: Array<{ x: number; label: string }> = []
  const firstHour = Math.ceil(from / 3_600_000) * 3_600_000
  for (let t = firstHour; t <= to; t += 3_600_000) {
    const label = fmtTime(t, locale.value)
    // Every 3rd local hour keeps the axis readable on a phone.
    if (Number(label.slice(0, 2)) % 3 === 0) ticks.push({ x: x(t), label: label.slice(0, 2) })
  }
  const nowV = props.status.currentLevelCm
  return {
    obs: path(obsPts),
    fc: path(fcPts),
    roadY: y(road),
    nowX: x(props.now),
    nowY: nowV === null ? null : y(nowV),
    bands,
    ticks,
  }
})
</script>

<template>
  <div class="now-view">
    <FirstVisitNotice />

    <section class="live card" :aria-label="t('next.tabs.now')">
      <div class="live-head">
        <span class="live-when">{{ measuredTxt }}</span>
      </div>
      <div class="live-main">
        <span class="live-level mono">{{ level === null ? '—' : signed(level) }}<span class="unit">cm</span></span>
        <span v-if="status.rising !== null" class="live-trend" :class="status.rising ? 'up' : 'down'">
          <span class="arrow" aria-hidden="true">{{ status.rising ? '↗' : '↘' }}</span>
          {{ t(status.rising ? 'data.trendRising' : 'data.trendFalling') }}
        </span>
      </div>

      <svg class="spark" :viewBox="`0 0 ${W} ${H}`" preserveAspectRatio="none" role="img" :aria-label="t('next.now.curveLabel')">
        <rect
          v-for="(b, i) in curve.bands"
          :key="i"
          :class="'band-' + b.kind"
          :x="b.x"
          :width="b.w"
          y="0"
          :height="H - PAD_B"
        />
        <line class="road" x1="0" :x2="W" :y1="curve.roadY" :y2="curve.roadY" />
        <path class="fc" :d="curve.fc" />
        <path class="obs" :d="curve.obs" />
        <line class="now-line" :x1="curve.nowX" :x2="curve.nowX" y1="0" :y2="H - PAD_B" />
        <circle v-if="curve.nowY !== null" class="now-dot" :cx="curve.nowX" :cy="curve.nowY" r="4" />
        <text v-for="tk in curve.ticks" :key="tk.x" class="tick" :x="tk.x" :y="H - 4">{{ tk.label }}</text>
      </svg>
      <p class="spark-key">
        <span class="k k-road"></span>{{ t('next.now.roadKey', { road: rules.cautionMaxCm }) }}
        <span class="k k-safe"></span>{{ t('data.legendSafe') }}
      </p>
    </section>

    <StatusHero :status="status" :rules="rules" :now="now" />

    <WindowsList :windows="status.windows" :now="now" :extended="false" :limit="4" @toggle-extended="emit('open-week')" />
  </div>
</template>

<style scoped>
.live {
  padding: 16px 16px 12px;
}
.live-head {
  font-size: 0.82rem;
  color: var(--text-muted);
}
.live-main {
  display: flex;
  align-items: baseline;
  gap: 14px;
  margin: 2px 0 10px;
}
.live-level {
  font-size: 3.4rem;
  font-weight: 600;
  line-height: 1;
  letter-spacing: -0.02em;
}
.unit {
  font-size: 1.1rem;
  font-weight: 500;
  margin-left: 4px;
  color: var(--text-secondary);
}
.live-trend {
  font-size: 1.05rem;
  font-weight: 600;
}
.live-trend .arrow {
  font-size: 1.3rem;
}
.live-trend.up {
  color: var(--verdict-caution-fg);
}
.live-trend.down {
  color: var(--verdict-safe-fg);
}
.spark {
  display: block;
  width: 100%;
  height: 120px;
  overflow: visible;
}
.band-safe {
  fill: var(--water-safe-fill);
}
.band-caution {
  fill: var(--water-caution-fill);
}
.road {
  stroke: var(--verdict-unsafe-accent);
  stroke-width: 1.2;
  stroke-dasharray: 4 3;
  vector-effect: non-scaling-stroke;
}
.obs,
.fc {
  fill: none;
  stroke: var(--text-primary);
  stroke-width: 2;
  vector-effect: non-scaling-stroke;
}
.fc {
  stroke: var(--text-muted);
  stroke-dasharray: 3 3;
}
.now-line {
  stroke: var(--accent);
  stroke-width: 1;
  vector-effect: non-scaling-stroke;
}
.now-dot {
  fill: var(--accent);
  stroke: var(--surface);
  stroke-width: 2;
}
.tick {
  font-family: var(--font-mono);
  font-size: 10px;
  fill: var(--text-muted);
  text-anchor: middle;
}
.spark-key {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 6px;
  margin: 6px 0 0;
  font-size: 0.75rem;
  color: var(--text-muted);
}
.k {
  display: inline-block;
  width: 14px;
  height: 8px;
  border-radius: 2px;
}
.k-road {
  height: 0;
  border-top: 2px dashed var(--verdict-unsafe-accent);
}
.k-safe {
  margin-left: 8px;
  background: var(--water-safe-fill);
}
</style>
