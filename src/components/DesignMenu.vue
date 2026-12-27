<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import { useDesign, type Design } from '@/composables/useDesign'
import { recordUse } from '@/lib/analytics'
import { isApp } from '@/lib/supabase'
import { setTheme, theme, type Theme } from '@/lib/theme'
import LangSwitcher from './LangSwitcher.vue'
import WidgetHelp from './WidgetHelp.vue'

// The site's one menu, behind a button that never moves: which page `/` shows
// (remembered on this device; picking one from a prototype URL also takes you
// to the front page), the colours and the language. In the phone app it also
// helps with the Home Screen widgets.

const { t, locale } = useI18n()
const route = useRoute()
const router = useRouter()
const { design, setDesign } = useDesign()
/** The page showing now, which a direct link can make another than the chosen one. */
const shown = computed<Design>(() =>
  route.name === 'next-v5' ? 'short' : route.name === 'next-v6' ? 'calendar' : design.value,
)

const open = ref(false)
const root = ref<HTMLElement | null>(null)
function toggle(): void {
  open.value = !open.value
  if (open.value) recordUse('menu')
}
function chooseTheme(c: Theme): void {
  if (c !== theme.value) recordUse('theme')
  setTheme(c)
}
function choose(d: Design): void {
  if (d !== shown.value) recordUse(`design-${d}`)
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
const THEMES: Theme[] = ['system', 'light', 'dark']
// The last two are written in Danish and English only (src/next/messages.ts).
const offered = computed(() =>
  options.filter((o) => o.value === 'classic' || o.value === 'new' || o.value === shown.value || ['da', 'en'].includes(locale.value)),
)
</script>

<template>
  <div ref="root" class="design-menu">
    <button type="button" class="burger" :aria-label="t('appMenu.menu')" :aria-expanded="open" aria-haspopup="true" @click="toggle()">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path :d="open ? 'M6 6l12 12M18 6L6 18' : 'M4 7h16M4 12h16M4 17h16'" /></svg>
    </button>

    <Transition name="pop">
      <div v-if="open" class="panel" role="menu" :aria-label="t('appMenu.title')">
        <p class="panel-title">{{ t('appMenu.title') }}</p>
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
        <div class="setting">
          <h2 id="menu-colours">{{ t('appMenu.colours') }}</h2>
          <div class="themes" role="radiogroup" aria-labelledby="menu-colours">
            <button v-for="c in THEMES" :key="c" type="button" role="radio" :aria-checked="theme === c" :class="{ on: theme === c }" @click="chooseTheme(c)">{{ t(`appMenu.${c}`) }}</button>
          </div>
        </div>
        <div class="setting line">
          <h2>{{ t('appMenu.language') }}</h2>
          <LangSwitcher />
        </div>
        <WidgetHelp v-if="isApp" />
        <a class="privacy" href="/privatliv.html">{{ t('appMenu.privacy') }}</a>
      </div>
    </Transition>
  </div>
</template>

<style scoped>
.panel {
  z-index: 40;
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

/* Fixed, so the button is always where it was. */
.design-menu {
  --top: calc(max(var(--safe-area-inset-top, 0px), env(safe-area-inset-top, 0px)) + 6px);
}
.burger {
  position: fixed;
  top: var(--top);
  left: max(12px, env(safe-area-inset-left, 0px));
  z-index: 41;
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  padding: 0;
  color: var(--text-primary);
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 12px;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}
.burger svg {
  width: 24px;
  height: 24px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2.2;
  stroke-linecap: round;
}
.design-menu .panel {
  position: fixed;
  top: calc(var(--top) + 52px);
  left: max(12px, env(safe-area-inset-left, 0px));
  width: min(340px, calc(100vw - 24px));
  max-height: calc(100dvh - var(--top) - 72px - max(var(--safe-area-inset-bottom, 0px), env(safe-area-inset-bottom, 0px)));
  overscroll-behavior: contain;
}
.design-menu .option {
  padding: 8px 10px;
}
.setting {
  margin: 12px 6px 0;
  padding-top: 12px;
  border-top: 1px solid var(--border);
}
.setting h2 {
  margin: 0;
  font-size: 0.95rem;
  font-weight: 700;
  letter-spacing: normal;
  text-transform: none;
  color: var(--text-primary);
}
.setting.line {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.setting :deep(select) {
  min-height: 44px;
}
.themes {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  margin-top: 8px;
  padding: 3px;
  background: var(--grid);
  border-radius: 12px;
}
.themes button {
  min-height: 44px;
  padding: 0 4px;
  font: inherit;
  font-size: 0.88rem;
  font-weight: 600;
  color: var(--text-secondary);
  background: none;
  border: 0;
  border-radius: 9px;
  cursor: pointer;
}
.themes .on {
  color: var(--text-primary);
  background: var(--surface);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.12);
}
.privacy {
  display: flex;
  align-items: center;
  min-height: 44px;
  margin: 12px 6px 0;
  border-top: 1px solid var(--border);
  font-size: 0.88rem;
  color: var(--text-secondary);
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
