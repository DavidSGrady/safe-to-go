import { computed, onBeforeUnmount, ref, type Ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useStatusStore } from '@/stores/status'
import { recordUse } from '@/lib/analytics'
import { splitDuration } from '@/lib/format'
import type { StatusResult } from '@/lib/types'

/**
 * The freshness chip: how old the newest measurement is, plus the
 * user-initiated refresh behind it. Shared by the front page's sticky controls
 * and the prototype's bottom dock so both say the same thing.
 */
export function useFreshness(status: Ref<StatusResult | null>, now: Ref<number>) {
  const { t } = useI18n()
  const store = useStatusStore()

  const freshness = computed(() => {
    const s = status.value
    if (!s || s.lastObservedAt === null) return null
    const { hours, minutes } = splitDuration(Math.max(0, now.value - s.lastObservedAt))
    const duration =
      hours > 0 ? t('common.agoHoursMinutes', { hours, minutes }) : t('common.agoMinutes', { minutes })
    return {
      fresh: s.dataFresh,
      text: s.dataFresh ? t('verdict.freshFresh', { duration }) : t('verdict.freshStale', { duration }),
      // Narrow screens: just the age.
      short:
        hours > 0
          ? t('common.agoHoursMinutesShort', { hours, minutes })
          : t('common.agoMinutesShort', { minutes }),
    }
  })

  // After a refresh that found nothing newer, the age text wouldn't change —
  // indistinguishable from a refresh that silently failed. Show
  // "checked just now · nothing new" for a few seconds so the outcome is
  // visible either way (new data updates the age text by itself).
  const checkedNoNew = ref(false)
  let checkedTimer: ReturnType<typeof setTimeout> | undefined
  async function checkForNew(): Promise<void> {
    recordUse('refresh')
    const before = status.value?.lastObservedAt ?? null
    // `fresh` skips the edge cache: this is an explicit user gesture, and without
    // it "checked · nothing new" could really mean "the cache hasn't rolled over".
    await store.refresh({ fresh: true })
    const after = status.value?.lastObservedAt ?? null
    if (before !== null && after === before) {
      checkedNoNew.value = true
      clearTimeout(checkedTimer)
      checkedTimer = setTimeout(() => (checkedNoNew.value = false), 6000)
    }
  }
  onBeforeUnmount(() => clearTimeout(checkedTimer))

  const chipRefreshing = ref(false)
  async function refreshNow(): Promise<void> {
    if (chipRefreshing.value) return
    chipRefreshing.value = true
    const started = Date.now()
    try {
      await checkForNew()
    } finally {
      // Keep the spin visible long enough to register as feedback.
      setTimeout(() => (chipRefreshing.value = false), Math.max(0, 400 - (Date.now() - started)))
    }
  }

  return { freshness, checkedNoNew, chipRefreshing, checkForNew, refreshNow }
}
