<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import LangSwitcher from '@/components/LangSwitcher.vue'
import { isApp } from '@/lib/supabase'
import { rememberFrontPageDay } from './frontPageDay'

defineProps<{ stationId: string }>()
const { t } = useI18n()
</script>

<template>
  <footer class="foot">
    <p>{{ t('footer.disclaimer') }}</p>
    <div class="row">
      <nav>
        <RouterLink v-if="!isApp" to="/" @click="rememberFrontPageDay(stationId, 0)">{{ t('nv.frontPage') }}</RouterLink>
        <a href="https://www.dmi.dk/vandstand/" target="_blank" rel="noopener">DMI</a>
        <a href="https://oplev.esbjerg.dk/oplev-naturen/ved-vandet/mandoe" target="_blank" rel="noopener">Esbjerg Kommune</a>
      </nav>
      <LangSwitcher />
    </div>
  </footer>
</template>

<style scoped>
.foot {
  display: grid;
  gap: 14px;
  color: var(--text-secondary);
  font-size: 0.82rem;
  line-height: 1.5;
}
.foot p {
  max-width: 68ch;
}
.row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
nav {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 18px;
}
nav a {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  color: var(--text-primary);
}
.foot :deep(select) {
  min-height: 44px;
}
</style>
