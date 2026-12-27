<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { STATIONS } from '@/lib/stations'
import { recordUse } from '@/lib/analytics'
import { stationUse } from '@/lib/uses'
import { useFreshness } from '@/composables/useFreshness'
import { usePullToRefresh } from '@/composables/usePullToRefresh'
import type { Crossings } from './useCrossings'

/** Which gauge the times come from, on the left; age of the measurement (tap to refresh) on the right. */
const props = defineProps<{ model: Crossings }>()
const { t } = useI18n()
const { stationId, status, now, time } = props.model
const { freshness, checkedNoNew, chipRefreshing, checkForNew, refreshNow } = useFreshness(status, now)
const { pullPx, ready, refreshing } = usePullToRefresh(checkForNew)
function pickStation(id: string): void {
  if (id !== stationId.value) recordUse(stationUse(id))
  stationId.value = id
}
const spinning = computed(() => chipRefreshing.value || refreshing.value)
</script>

<template>
  <div v-if="pullPx > 0" class="pull" :class="{ ready }" :style="{ height: pullPx + 'px' }" aria-hidden="true"></div>
  <div class="bar">
    <div class="seg" role="group" :aria-label="t('nv.station')">
      <span class="gauge" aria-hidden="true">{{ t('nv.gauge') }}</span>
      <button
        v-for="s in STATIONS"
        :key="s.id"
        type="button"
        :class="{ active: s.id === stationId }"
        :aria-pressed="s.id === stationId"
        @click="pickStation(s.id)"
      >
        {{ s.name }}
      </button>
    </div>
    <button v-if="freshness" type="button" class="age" @click="refreshNow()">
      {{ checkedNoNew ? t('data.checkedNoNewShort') : t('nv.measuredAt', { time: time(status?.lastObservedAt ?? now) }) }}<span class="visually-hidden">. {{ t('nv.refresh') }}</span>
      <svg :class="{ spin: spinning }" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.34-5.66" /><path d="M20 4v4.5h-4.5" /></svg>
    </button>
    <span class="visually-hidden" role="status">{{ checkedNoNew ? t('data.checkedNoNewShort') : '' }}</span>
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
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 0 8px;
}
.bar {
  position: relative;
}
.seg {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}
.gauge {
  color: var(--ink-soft);
  font-size: 0.88rem;
  white-space: nowrap;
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
@media (max-width: 385px) {
  .seg {
    gap: 8px;
  }
  .seg button {
    font-size: 0.86rem;
  }
  .gauge,
  .age {
    font-size: 0.82rem;
    gap: 4px;
  }
}
@media (min-width: 800px) {
  .bar {
    justify-content: flex-start;
    column-gap: 28px;
  }
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
