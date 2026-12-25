<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import { useDesign, type Design } from '@/composables/useDesign'
import { isApp } from '@/lib/supabase'
import WidgetHelp from './WidgetHelp.vue'

// Header menu for choosing which page `/` shows. The choice is remembered on
// this device; picking one from a prototype URL also takes you to the front
// page. In the phone app the same menu helps with the Home Screen widgets.

const { t, locale } = useI18n()
const route = useRoute()
const router = useRouter()
const { design, setDesign } = useDesign()
/** The page showing now, which a direct link can make another than the chosen one. */
const shown = computed<Design>(() =>
  route.name === 'next-v5' ? 'short' : route.name === 'next-v6' ? 'calendar' : design.value,
)

const heading = computed(() => (isApp ? t('appMenu.title') : t('design.title')))

const open = ref(false)
const root = ref<HTMLElement | null>(null)
// Where the button sits differs per design and screen width, so place the
// panel under it but clamped to stay 16 px inside the screen.
const panelLeft = ref(0)
function toggle(): void {
  if (!open.value && root.value) {
    const r = root.value.getBoundingClientRect()
    const vw = document.documentElement.clientWidth
    const w = Math.min(300, vw - 32)
    const x = Math.min(Math.max(16, r.right - w), vw - 16 - w)
    panelLeft.value = x - r.left
  }
  open.value = !open.value
}

function choose(d: Design): void {
  open.value = false
  setDesign(d)
  if (route.path !== '/') void router.push('/')
  window.scrollTo(0, 0)
}

function onDocPointer(e: PointerEvent): void {
  if (root.value && !root.value.contains(e.target as Node)) open.value = false
}
function onKey(e: KeyboardEvent): void {
  if (e.key === 'Escape') open.value = false
}
watch(open, (o) => {
  if (o) {
    document.addEventListener('pointerdown', onDocPointer)
    document.addEventListener('keydown', onKey)
  } else {
    document.removeEventListener('pointerdown', onDocPointer)
    document.removeEventListener('keydown', onKey)
  }
})
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocPointer)
  document.removeEventListener('keydown', onKey)
})

const options: { value: Design; title: string; body: string }[] = [
  { value: 'classic', title: 'design.classic', body: 'design.classicBody' },
  { value: 'new', title: 'design.new', body: 'design.newBody' },
  { value: 'short', title: 'design.short', body: 'design.shortBody' },
  { value: 'calendar', title: 'design.calendar', body: 'design.calendarBody' },
]
// The last two are written in Danish and English only (src/next/messages.ts).
const offered = computed(() =>
  options.filter((o) => o.value === 'classic' || o.value === 'new' || o.value === shown.value || ['da', 'en'].includes(locale.value)),
)
</script>

<template>
  <div ref="root" class="design-menu">
    <button
      type="button"
      class="trigger"
      :class="{ invite: !isApp && shown === 'classic' }"
      :aria-expanded="open"
      aria-haspopup="true"
      @click="toggle"
    >
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <rect x="2" y="2.5" width="12" height="11" rx="2" />
        <path d="M2 10h12" />
      </svg>
      {{ isApp ? t('appMenu.menu') : shown === 'classic' ? t('design.tryNew') : t('design.menu') }}
    </button>

    <Transition name="pop">
      <div v-if="open" class="panel" :style="{ left: panelLeft + 'px' }" role="menu" :aria-label="heading">
        <p class="panel-title">{{ heading }}</p>
        <button
          v-for="o in offered"
          :key="o.value"
          type="button"
          role="menuitemradio"
          class="option"
          :class="{ on: shown === o.value }"
          :aria-checked="shown === o.value"
          @click="choose(o.value)"
        >
          <span class="radio" aria-hidden="true"></span>
          <span class="option-text">
            <span class="option-title">
              {{ t(o.title) }}
              <span v-if="o.value !== 'classic'" class="beta">{{ t('design.beta') }}</span>
            </span>
            <span class="option-body">{{ t(o.body) }}</span>
          </span>
        </button>
        <p class="panel-note">{{ t('design.note') }}</p>
        <WidgetHelp v-if="isApp" />
      </div>
    </Transition>
  </div>
</template>

<style scoped>
.design-menu {
  position: relative;
}
.trigger {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 34px;
  padding: 0 12px;
  font: inherit;
  font-size: 0.85rem;
  font-weight: 600;
  white-space: nowrap;
  color: var(--text-primary);
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 999px;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}
.trigger svg {
  width: 15px;
  height: 15px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.6;
}
/* On the current design the button invites trying the new one. */
.trigger.invite {
  color: var(--accent);
  border-color: color-mix(in srgb, var(--accent) 45%, var(--border));
}
.trigger:active {
  transform: scale(0.96);
}

.panel {
  position: absolute;
  top: calc(100% + 8px);
  z-index: 40;
  width: min(300px, calc(100vw - 32px));
  max-height: calc(100dvh - 140px);
  overflow-y: auto;
  padding: 10px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 16px;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.18);
}
.panel-title {
  margin: 4px 6px 8px;
  font-size: 0.78rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--text-muted);
}
.option {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  width: 100%;
  padding: 10px;
  font: inherit;
  text-align: left;
  color: var(--text-primary);
  background: none;
  border: 0;
  border-radius: 12px;
  cursor: pointer;
}
.option.on {
  background: var(--grid);
}
.option:active {
  background: color-mix(in srgb, var(--grid), var(--text-primary) 8%);
}
.radio {
  flex-shrink: 0;
  width: 18px;
  height: 18px;
  margin-top: 1px;
  border: 2px solid var(--border-strong);
  border-radius: 50%;
}
.option.on .radio {
  border-color: var(--accent);
  box-shadow: inset 0 0 0 3px var(--surface);
  background: var(--accent);
}
.option-text {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.option-title {
  font-weight: 700;
  font-size: 0.95rem;
}
.option-body {
  font-size: 0.82rem;
  color: var(--text-secondary);
}
.beta {
  margin-left: 4px;
  padding: 0 6px;
  font-size: 0.66rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--info-accent);
  border: 1px solid currentColor;
  border-radius: 999px;
  vertical-align: 2px;
}
.panel-note {
  margin: 8px 6px 2px;
  font-size: 0.76rem;
  color: var(--text-muted);
}

.pop-enter-active,
.pop-leave-active {
  transition:
    opacity 0.14s ease,
    transform 0.14s ease;
}
.pop-enter-from,
.pop-leave-to {
  opacity: 0;
  transform: translateY(-4px);
}
</style>
