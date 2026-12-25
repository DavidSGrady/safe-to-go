<script setup lang="ts">
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'

// Phone app only: help with putting the widget on the Home Screen. Android lets
// an app ask for it (HomeWidgets.kt), so there it takes one tap. iPhone doesn't,
// nor do some Android home screens: those get the steps in words.

type Widget = 'poster' | 'clock'
interface Native {
  getPlatform?(): string
  Plugins?: { HomeWidgets?: { add(o: { widget: Widget }): Promise<{ asked: boolean }> } }
}

const { t } = useI18n()
const native = (window as unknown as { Capacitor?: Native }).Capacitor
const android = native?.getPlatform?.() === 'android'
const plugin = android ? native?.Plugins?.HomeWidgets : undefined
const steps = ref(!plugin)

async function add(widget: Widget): Promise<void> {
  const asked = await plugin?.add({ widget }).then((r) => r.asked, () => false)
  if (!asked) steps.value = true
}
</script>

<template>
  <section class="widgets">
    <h2>{{ t('appMenu.widget') }}</h2>
    <p>{{ t('appMenu.widgetBody') }}</p>
    <div v-if="plugin" class="add">
      <button type="button" @click="add('poster')">{{ t('appMenu.poster') }}</button>
      <button type="button" @click="add('clock')">{{ t('appMenu.clock') }}</button>
    </div>
    <p v-if="steps">{{ t(android ? 'appMenu.stepsAndroid' : 'appMenu.stepsIos') }}</p>
  </section>
</template>

<style scoped>
.widgets {
  margin: 12px 6px 4px;
  padding-top: 12px;
  border-top: 1px solid var(--border);
  color: var(--text-primary);
}
.widgets h2 {
  margin: 0;
  font-size: 0.95rem;
  font-weight: 700;
  letter-spacing: normal;
  text-transform: none;
  color: inherit;
}
.widgets p {
  margin: 2px 0 0;
  font-size: 0.82rem;
  color: var(--text-secondary);
}
.add {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
  margin-top: 10px;
}
.widgets button {
  min-height: 44px;
  padding: 4px 10px;
  font: inherit;
  font-size: 0.85rem;
  font-weight: 600;
  line-height: 1.2;
  color: var(--accent);
  background: none;
  border: 1px solid color-mix(in srgb, var(--accent) 45%, var(--border));
  border-radius: 12px;
}
</style>
