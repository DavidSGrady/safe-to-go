<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { STATIONS } from '@/lib/stations'
import { useFreshness } from '@/composables/useFreshness'
import { usePullToRefresh } from '@/composables/usePullToRefresh'
import type { Crossings } from './useCrossings'

/** Top bar of every proposal: station on the left, age of the measurement (tap to refresh) on the right. */
const props = defineProps<{ model: Crossings; onColor?: boolean }>()
const { t } = useI18n()
const { stationId, status, now, time } = props.model
const { freshness, checkedNoNew, chipRefreshing, checkForNew, refreshNow } = useFreshness(status, now)
const { pullPx, ready, refreshing } = usePullToRefresh(checkForNew)
const spinning = computed(() => chipRefreshing.value || refreshing.value)
</script>

<template>
  <div v-if="pullPx > 0" class="pull" :class="{ ready }" :style="{ height: pullPx + 'px' }" aria-hidden="true"></div>
  <div class="bar" :class="{ 'on-color': onColor }">
    <div class="seg" role="group" :aria-label="t('nv.station')">
      <button
        v-for="s in STATIONS"
        :key="s.id"
        type="button"
        :class="{ active: s.id === stationId }"
        :aria-pressed="s.id === stationId"
        @click="stationId = s.id"
      >
        {{ s.name }}
      </button>
    </div>
    <button v-if="freshness" type="button" class="age" :aria-label="`${freshness.text}. ${t('nv.refresh')}`" @click="refreshNow()">
      <span role="status">{{ checkedNoNew ? t('data.checkedNoNewShort') : t('nv.measuredAt', { time: time(status?.lastObservedAt ?? now) }) }}</span>
      <svg :class="{ spin: spinning }" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.34-5.66" /><path d="M20 4v4.5h-4.5" /></svg>
    </button>
  </div>
</template>

<style scoped>
.pull {
  background: currentColor;
  opacity: 0.08;
}
.pull.ready {
  opacity: 0.18;
}
.bar {
  --line: var(--border-strong);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.bar.on-color {
  --line: var(--on-line);
}
.seg {
  display: flex;
  gap: 18px;
}
.seg button {
  position: relative;
  min-height: 44px;
  padding: 0;
  border: 0;
  background: none;
  font-size: 0.94rem;
  font-weight: 500;
  white-space: nowrap;
  opacity: 0.85;
  cursor: pointer;
}
.seg button.active {
  font-weight: 600;
  opacity: 1;
}
.seg button.active::after {
  content: '';
  position: absolute;
  inset: auto 0 8px;
  height: 2px;
  background: currentColor;
}
.age {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-height: 44px;
  padding: 0;
  border: 0;
  background: none;
  font-size: 0.88rem;
  white-space: nowrap;
  cursor: pointer;
}
.age svg {
  width: 17px;
  height: 17px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2.2;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.spin {
  animation: spin 0.8s linear infinite;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
