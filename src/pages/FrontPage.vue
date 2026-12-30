<script setup lang="ts">
import { defineAsyncComponent, onBeforeUnmount, onMounted, watch, watchEffect } from 'vue'
import { useDesign } from '@/composables/useDesign'
import { recordUse } from '@/lib/analytics'
import { isApp, isDemoMode } from '@/lib/supabase'
import { viewFrom } from '@/lib/stationView'
import DataPage from '@/pages/DataPage.vue'
import { useStatusStore } from '@/stores/status'
import { todayAnswer } from '@/tide-pages/answer'

// The public front page at `/`: the standard page, or another one for visitors
// who picked it in the menu. Same URL either way, so links, bookmarks and visit
// counting are unaffected. The phone app opens here too.
const NextPage = defineAsyncComponent(() => import('@/pages/NextPage.vue'))
const NextV5Page = defineAsyncComponent(() => import('@/pages/NextV5Page.vue'))
const NextV6Page = defineAsyncComponent(() => import('@/pages/NextV6Page.vue'))
const { design } = useDesign()

watchEffect(() => {
  const c = document.documentElement.classList
  const ownFoot = design.value === 'short' || design.value === 'calendar'
  // The static FAQ below #app (index.html sets the same two before first paint):
  // clear of the bottom dock, and not under the pages that end in their own footer.
  c.toggle('design-new', design.value === 'new')
  c.toggle('design-own-foot', ownFoot)
  // In the app these two start below the phone's clock; the others draw behind it.
  c.toggle('below-clock', isApp && !ownFoot)
})

// Today's crossing windows in the static text below #app, so that a search
// engine's copy of the page holds them too. Always from Ribe Kammersluse, which
// the limit is for. Real time, not the admin preview's.
const RIBE = '9006701'
const store = useStatusStore()
watch(
  () => [store.readingsByStation, store.predictionsByStation, store.forecastByStation, store.rules] as const,
  ([readings, predictions, forecast, rules]) => {
    const el = document.getElementById('seo-today')
    if (!el) return
    const text =
      rules && readings[RIBE] && !isDemoMode
        ? todayAnswer(viewFrom(readings[RIBE], predictions[RIBE] ?? [], forecast[RIBE] ?? [], rules, Date.now()), Date.now())
        : null
    el.textContent = text
    el.hidden = !text
  },
  { immediate: true },
)

// Count when someone gets down to the FAQ and stays a second; scrolling past
// is not reading. It is static text below #app (index.html), so no component
// of its own can tell.
let faqTimer: ReturnType<typeof setTimeout> | undefined
let faqSeen: IntersectionObserver | undefined
onMounted(() => {
  const faq = document.getElementById('seo-info')
  if (!faq) return
  faqSeen = new IntersectionObserver(
    (entries) => {
      clearTimeout(faqTimer)
      if (entries[entries.length - 1].isIntersecting) faqTimer = setTimeout(() => recordUse('faq'), 1000)
    },
    { rootMargin: '0px 0px -25% 0px' },
  )
  faqSeen.observe(faq)
})
onBeforeUnmount(() => {
  clearTimeout(faqTimer)
  faqSeen?.disconnect()
})
</script>

<template>
  <NextPage v-if="design === 'new'" compact tinted front />
  <NextV5Page v-else-if="design === 'short'" />
  <NextV6Page v-else-if="design === 'calendar'" />
  <DataPage v-else />
</template>
