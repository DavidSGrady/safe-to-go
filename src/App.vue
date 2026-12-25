<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import DesignMenu from '@/components/DesignMenu.vue'

// One menu, at the same spot on every page it can choose between. Not on the
// shop display, the login or the admin page.
const route = useRoute()
const hasMenu = computed(() => route.name === 'home' || String(route.name ?? '').startsWith('next'))
</script>

<template>
  <DesignMenu v-if="hasMenu" />
  <RouterView />
</template>
