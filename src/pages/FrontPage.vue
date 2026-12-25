<script setup lang="ts">
import { defineAsyncComponent, watchEffect } from 'vue'
import { useDesign } from '@/composables/useDesign'
import { isApp } from '@/lib/supabase'
import DesignMenu from '@/components/DesignMenu.vue'
import DataPage from '@/pages/DataPage.vue'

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
</script>

<template>
  <!-- In the app: one button, at the same spot on every page. -->
  <DesignMenu v-if="isApp" />
  <NextPage v-if="design === 'new'" compact tinted front />
  <NextV5Page v-else-if="design === 'short'" />
  <NextV6Page v-else-if="design === 'calendar'" />
  <DataPage v-else />
</template>
