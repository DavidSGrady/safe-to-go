<script setup lang="ts">
import { defineAsyncComponent } from 'vue'
import { useDesign } from '@/composables/useDesign'
import DataPage from '@/pages/DataPage.vue'

// The public front page at `/`: the current design, or the new bottom-dock
// design (beta) for visitors who picked it in the Design menu. Same URL either
// way, so links, bookmarks and visit counting are unaffected.
const NextPage = defineAsyncComponent(() => import('@/pages/NextPage.vue'))
const { design } = useDesign()
</script>

<template>
  <NextPage v-if="design === 'new'" compact tinted front />
  <DataPage v-else />
</template>
