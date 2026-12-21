<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { isDemoMode } from '@/lib/supabase'
import { splitDuration } from '@/lib/format'
import type { Crossings } from './useCrossings'

/** The site's own warnings about old or missing data, in the same words as the front page. */
const props = defineProps<{ model: Crossings }>()
const { t } = useI18n()
const { status, now, store, loading, time } = props.model

function ago(ms: number): string {
  const { hours, minutes } = splitDuration(ms)
  return hours > 0 ? t('common.agoHoursMinutes', { hours, minutes }) : t('common.agoMinutes', { minutes })
}

const notes = computed(() => {
  const s = status.value
  const out: string[] = []
  if (isDemoMode) out.push(t('demo.banner'))
  if (!s) {
    if (!loading.value) out.push(t('nv.failed'))
    return out
  }
  if (store.error) out.push(t('next.toast.failed'))
  if (s.state === 'unknown') out.push(t('verdict.unknownSub'))
  else if (!s.dataFresh && s.lastObservedAt !== null)
    out.push(t('verdict.staleBanner', { duration: ago(now.value - s.lastObservedAt) }))
  if (s.forecastStale && s.forecastGeneratedAt !== null)
    out.push(t('verdict.forecastStaleBanner', { time: time(s.forecastGeneratedAt) }))
  return out
})
</script>

<template>
  <div v-if="notes.length" class="notes" role="status">
    <p v-for="n in notes" :key="n">{{ n }}</p>
    <button v-if="!status && !loading" type="button" @click="store.refresh({ fresh: true })">{{ t('nv.retry') }}</button>
  </div>
  <p v-else-if="!status" class="loading" role="status">{{ t('nv.loading') }}</p>
</template>

<style scoped>
.notes {
  display: grid;
  gap: 6px;
  padding: 12px 14px;
  border-radius: 10px;
  background: var(--verdict-caution-bg);
  color: var(--verdict-caution-fg);
  font-size: 0.9rem;
  line-height: 1.4;
}
.notes button {
  justify-self: start;
  min-height: 44px;
  padding: 0;
  border: 0;
  background: none;
  font-weight: 600;
  text-decoration: underline;
  text-underline-offset: 4px;
  cursor: pointer;
}
/* Only shows if the wait is long enough to wonder about. */
.loading {
  color: var(--text-secondary);
  animation: appear 0.2s 0.7s both;
}
@keyframes appear {
  from {
    opacity: 0;
  }
}
</style>
