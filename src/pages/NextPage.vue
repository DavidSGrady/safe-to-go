<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { storeToRefs } from 'pinia'
import { useStatusStore } from '@/stores/status'
import { isDemoMode } from '@/lib/supabase'
import { fmtTime } from '@/lib/format'
import { STATIONS, stationName } from '@/lib/stations'
import { useFreshness } from '@/composables/useFreshness'
import { usePullToRefresh } from '@/composables/usePullToRefresh'
import LangSwitcher from '@/components/LangSwitcher.vue'
import NowView from '@/components/next/NowView.vue'
import WeekView from '@/components/next/WeekView.vue'
import DataPage from '@/pages/DataPage.vue'

// PROTOTYPE (/next): the front page with its controls moved into a bottom
// dock within thumb reach, three swipeable views (Now · Day · Week), and an
// explicit offline state. The Day view IS the current front page, embedded
// without its own chrome, so the rows, cm values and windows are unchanged.

const { t, locale } = useI18n()
const route = useRoute()
const store = useStatusStore()
const { statusByStation, readingsByStation, forecastByStation, rules, loading, now, primaryStationId } =
  storeToRefs(store)

onMounted(() => store.start())

// --- Station: set once, rarely changed → lives up top. Uses the site-wide
// selection (persisted), so /status follows the same choice. ---
const stationId = computed<string>({
  get: () => primaryStationId.value,
  set: (v) => store.setSelectedStations([v]),
})
const viewStatus = computed(() => statusByStation.value[stationId.value] ?? null)

// --- Views ---
type View = 'now' | 'day' | 'week'
const VIEWS: View[] = ['now', 'day', 'week']
const VIEW_KEY = 'next.view'
const savedView = sessionStorage.getItem(VIEW_KEY) as View | null
const view = ref<View>(savedView && VIEWS.includes(savedView) ? savedView : 'now')
watch(view, (v) => sessionStorage.setItem(VIEW_KEY, v))

const DAY_MIN = -1
const DAY_MAX = 6
const dayOffset = ref(0)

const dayRef = ref<InstanceType<typeof DataPage> | null>(null)
const slideName = ref('slide-next')
// Each view keeps its own scroll position (they share the window).
const scrollByView: Partial<Record<View, number>> = {}

function go(next: View): void {
  if (next === view.value) return
  slideName.value = VIEWS.indexOf(next) > VIEWS.indexOf(view.value) ? 'slide-next' : 'slide-prev'
  scrollByView[view.value] = window.scrollY
  view.value = next
}

function onEntered(): void {
  const saved = scrollByView[view.value]
  if (view.value === 'day' && saved === undefined) dayRef.value?.jumpToNow(false)
  else window.scrollTo(0, saved ?? 0)
}

// Re-tapping the active tab is "take me home": top of Now/Week, and on Day,
// back to today with the current row centred.
function onTab(v: View): void {
  if (v !== view.value) return go(v)
  if (v === 'day') {
    dayOffset.value = 0
    void nextTick(() => dayRef.value?.jumpToNow(true))
  } else {
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }
}

function stepDay(delta: number): void {
  const next = Math.min(DAY_MAX, Math.max(DAY_MIN, dayOffset.value + delta))
  if (next === dayOffset.value) return
  dayOffset.value = next
  void nextTick(() => {
    if (next === 0) dayRef.value?.jumpToNow(false)
    else window.scrollTo(0, 0)
  })
}

function openDay(offset: number): void {
  dayOffset.value = offset
  scrollByView.day = undefined
  // Today → centred on now; any other day → from midnight.
  if (offset !== 0) scrollByView.day = 0
  go('day')
}

const dayLabel = computed(() => {
  const anchor = now.value + dayOffset.value * 24 * 60 * 60_000
  const date = new Intl.DateTimeFormat(locale.value, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'Europe/Copenhagen',
  }).format(anchor)
  if (dayOffset.value === 0) return `${t('common.today')} · ${date}`
  if (dayOffset.value === 1) return `${t('common.tomorrow')} · ${date}`
  if (dayOffset.value === -1) return `${t('next.yesterday')} · ${date}`
  return date
})

// --- Swipe between views (horizontal, deliberate, quick). Vertical scrolling
// and taps are left alone. ---
let sx = 0
let sy = 0
let st = 0
let tracking = false
function onTouchStart(e: TouchEvent): void {
  if (e.touches.length !== 1) return
  const el = e.target as HTMLElement
  tracking = !el.closest?.('input, select, textarea, .no-swipe')
  sx = e.touches[0].clientX
  sy = e.touches[0].clientY
  st = Date.now()
}
function onTouchEnd(e: TouchEvent): void {
  if (!tracking) return
  tracking = false
  const dx = e.changedTouches[0].clientX - sx
  const dy = e.changedTouches[0].clientY - sy
  if (Date.now() - st > 700 || Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return
  const i = VIEWS.indexOf(view.value) + (dx < 0 ? 1 : -1)
  if (i >= 0 && i < VIEWS.length) go(VIEWS[i])
}

// --- Freshness + refresh (one implementation with the front page) ---
const { freshness, checkedNoNew, chipRefreshing, checkForNew, refreshNow } = useFreshness(viewStatus, now)
const { pullPx, ready, refreshing } = usePullToRefresh(checkForNew)

// --- Offline: the data already on the phone covers days ahead, so windows
// stay valid; say so instead of failing silently. `?offline=1` simulates it
// for the prototype. ---
const online = ref(navigator.onLine)
const setOnline = () => (online.value = navigator.onLine)
onMounted(() => {
  window.addEventListener('online', setOnline)
  window.addEventListener('offline', setOnline)
})
onBeforeUnmount(() => {
  window.removeEventListener('online', setOnline)
  window.removeEventListener('offline', setOnline)
})
const simulateOffline = computed(() => route.query.offline === '1')
const loadedAt = ref<number | null>(null)
watch(readingsByStation, () => (loadedAt.value = Date.now()))
const offline = computed(() => simulateOffline.value || !online.value || !!store.error)

// --- Now tab: the live level is always visible in the dock. ---
const nowTab = computed(() => {
  const s = viewStatus.value
  if (!s || s.currentLevelCm === null) return null
  const v = Math.round(s.currentLevelCm)
  return { text: `${v > 0 ? '+' : ''}${v}`, rising: s.rising, state: s.state }
})
</script>

<template>
  <div class="shell" @touchstart.passive="onTouchStart" @touchend.passive="onTouchEnd">
    <div v-if="pullPx > 0 || refreshing" class="ptr" :style="{ height: pullPx + 'px' }" role="status">
      <span class="ptr-icon" :class="{ spin: refreshing, ready }" aria-hidden="true">⟳</span>
    </div>

    <header class="top">
      <div class="brand-wrap">
        <span class="brand">{{ t('app.title') }}</span>
        <span class="proto">{{ t('next.prototype') }}</span>
      </div>
      <LangSwitcher />
    </header>

    <div class="seg" role="group" :aria-label="t('data.stationLabel')">
      <button
        v-for="s in STATIONS"
        :key="s.id"
        type="button"
        class="seg-btn"
        :class="{ active: s.id === stationId }"
        :aria-pressed="s.id === stationId"
        @click="stationId = s.id"
      >
        {{ s.name }}
      </button>
    </div>

    <p v-if="isDemoMode" class="banner demo">{{ t('demo.banner') }}</p>
    <p v-if="offline" class="banner offline" role="status">
      <strong>{{ t('next.offline.title') }}</strong>
      {{ t('next.offline.body', { time: loadedAt ? fmtTime(loadedAt, locale) : '—' }) }}
    </p>
    <p
      v-if="view !== 'day' && viewStatus?.forecastStale && viewStatus.forecastGeneratedAt"
      class="banner stale"
      role="status"
    >
      {{ t('verdict.forecastStaleBanner', { time: fmtTime(viewStatus.forecastGeneratedAt, locale) }) }}
    </p>

    <div v-if="loading && !viewStatus" class="card skeleton" aria-busy="true"></div>

    <main v-else-if="viewStatus && rules" class="views">
      <Transition :name="slideName" mode="out-in" @after-enter="onEntered">
        <KeepAlive>
          <NowView
            v-if="view === 'now'"
            key="now"
            :status="viewStatus"
            :rules="rules"
            :readings="readingsByStation[stationId] ?? []"
            :now="now"
            :station-name="stationName(stationId)"
            @open-week="go('week')"
          />
          <DataPage
            v-else-if="view === 'day'"
            key="day"
            ref="dayRef"
            embedded
            v-model:station-id="stationId"
            v-model:day-offset="dayOffset"
          />
          <WeekView
            v-else
            key="week"
            :status="viewStatus"
            :rules="rules"
            :readings="readingsByStation[stationId] ?? []"
            :forecast="forecastByStation[stationId] ?? []"
            :now="now"
            @open-day="openDay"
          />
        </KeepAlive>
      </Transition>

      <footer v-if="view === 'now'" class="foot muted">
        <p>{{ t('footer.disclaimer') }}</p>
        <p>
          <RouterLink to="/">{{ t('next.backToCurrent') }}</RouterLink>
          ·
          <RouterLink to="/next?offline=1">{{ t('next.tryOffline') }}</RouterLink>
        </p>
      </footer>
    </main>

    <nav class="dock" :aria-label="t('next.dockLabel')">
      <div class="ctx">
        <div v-if="view === 'day'" class="stepper">
          <button
            type="button"
            class="step"
            :disabled="dayOffset <= DAY_MIN"
            :aria-label="t('next.prevDay')"
            @click="stepDay(-1)"
          >
            ‹
          </button>
          <button type="button" class="step-label" @click="onTab('day')">{{ dayLabel }}</button>
          <button
            type="button"
            class="step"
            :disabled="dayOffset >= DAY_MAX"
            :aria-label="t('next.nextDay')"
            @click="stepDay(1)"
          >
            ›
          </button>
        </div>

        <span v-if="offline" class="fresh is-offline" :class="{ wide: view !== 'day' }">
          <span class="fresh-dot" aria-hidden="true"></span>{{ t('next.offline.chip') }}
        </span>
        <button
          v-else-if="freshness"
          type="button"
          class="fresh"
          :class="{ stale: !freshness.fresh, wide: view !== 'day' }"
          :title="t('common.refresh')"
          @click="refreshNow()"
        >
          <span class="fresh-dot" aria-hidden="true"></span>
          <span role="status">
            <template v-if="checkedNoNew && !chipRefreshing">{{
              view === 'day' ? t('data.checkedNoNewShort') : t('data.checkedNoNew')
            }}</template>
            <template v-else>{{ view === 'day' ? freshness.short : freshness.text }}</template>
          </span>
          <span class="fresh-icon" :class="{ spin: chipRefreshing }" aria-hidden="true">
            {{ checkedNoNew && !chipRefreshing ? '✓' : '⟳' }}
          </span>
          <span class="visually-hidden">{{ t('common.refresh') }}</span>
        </button>
      </div>

      <div class="tabs" role="tablist">
        <button
          type="button"
          role="tab"
          class="tab"
          :class="{ active: view === 'now' }"
          :aria-selected="view === 'now'"
          @click="onTab('now')"
        >
          <span class="tab-top">
            <template v-if="nowTab">
              <span class="state-dot" :class="'is-' + nowTab.state" aria-hidden="true"></span>
              <span class="mono tab-level">{{ nowTab.text }}</span>
              <span class="tab-unit">cm</span>
              <span v-if="nowTab.rising !== null" class="tab-trend" aria-hidden="true">{{
                nowTab.rising ? '↗' : '↘'
              }}</span>
            </template>
            <template v-else>—</template>
          </span>
          <span class="tab-label">{{ t('next.tabs.now') }}</span>
        </button>
        <button
          type="button"
          role="tab"
          class="tab"
          :class="{ active: view === 'day' }"
          :aria-selected="view === 'day'"
          @click="onTab('day')"
        >
          <svg class="tab-icon" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 6h10M4 10h14M4 14h7M4 18h12" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
          </svg>
          <span class="tab-label">{{ t('next.tabs.day') }}</span>
        </button>
        <button
          type="button"
          role="tab"
          class="tab"
          :class="{ active: view === 'week' }"
          :aria-selected="view === 'week'"
          @click="onTab('week')"
        >
          <svg class="tab-icon" viewBox="0 0 24 24" aria-hidden="true">
            <rect x="3.5" y="5" width="17" height="15" rx="2.5" fill="none" stroke="currentColor" stroke-width="2" />
            <path d="M3.5 10h17M8 3v4M16 3v4" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
          </svg>
          <span class="tab-label">{{ t('next.tabs.week') }}</span>
        </button>
      </div>
    </nav>
  </div>
</template>

<style scoped>
.shell {
  max-width: 640px;
  margin: 0 auto;
  /* Room for the dock (context row + tabs) so nothing hides under it. */
  padding: 12px 16px calc(132px + env(safe-area-inset-bottom));
  min-height: 100vh;
}

.top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  margin-bottom: 10px;
}
.brand-wrap {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  min-width: 0;
}
.brand {
  font-weight: 700;
  font-size: 1.05rem;
  line-height: 1.2;
  letter-spacing: -0.01em;
}
.proto {
  font-size: 0.68rem;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--info-accent);
  border: 1px solid currentColor;
  border-radius: 999px;
  padding: 0 7px;
}

.seg {
  display: flex;
  background: var(--grid);
  border-radius: 12px;
  padding: 3px;
  margin-bottom: 12px;
}
.seg-btn {
  flex: 1;
  font: inherit;
  font-size: 0.9rem;
  font-weight: 600;
  color: var(--text-secondary);
  background: none;
  border: 0;
  border-radius: 9px;
  padding: 7px 10px;
  cursor: pointer;
}
.seg-btn.active {
  background: var(--surface);
  color: var(--text-primary);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08);
}

.banner {
  border-radius: 12px;
  padding: 10px 12px;
  font-size: 0.86rem;
  margin: 0 0 12px;
}
.banner.demo,
.banner.stale {
  background: var(--verdict-caution-bg);
  border: 1px solid var(--verdict-caution-bd);
  color: var(--verdict-caution-fg);
}
.banner.offline {
  background: var(--conf-low-bg);
  border: 1px solid var(--border-strong);
  color: var(--conf-low-fg);
}

.skeleton {
  height: 240px;
}

.foot {
  margin-top: 20px;
}
.foot p {
  margin: 0 0 6px;
}

/* --- View transitions --- */
.slide-next-enter-active,
.slide-next-leave-active,
.slide-prev-enter-active,
.slide-prev-leave-active {
  transition:
    transform 0.16s ease,
    opacity 0.16s ease;
}
.slide-next-enter-from,
.slide-prev-leave-to {
  transform: translateX(28px);
  opacity: 0;
}
.slide-next-leave-to,
.slide-prev-enter-from {
  transform: translateX(-28px);
  opacity: 0;
}
@media (prefers-reduced-motion: reduce) {
  .slide-next-enter-active,
  .slide-next-leave-active,
  .slide-prev-enter-active,
  .slide-prev-leave-active {
    transition: none;
  }
}

/* --- Pull to refresh --- */
.ptr {
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
}
.ptr-icon {
  font-size: 1.2rem;
  color: var(--text-muted);
  transition: transform 0.15s;
}
.ptr-icon.ready {
  transform: rotate(180deg);
  color: var(--accent);
}
.ptr-icon.spin,
.fresh-icon.spin {
  animation: spin 0.8s linear infinite;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

/* --- Dock --- */
.dock {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 20;
  background: color-mix(in srgb, var(--surface) 92%, transparent);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  border-top: 1px solid var(--border);
  padding-bottom: env(safe-area-inset-bottom);
}
.ctx,
.tabs {
  max-width: 640px;
  margin: 0 auto;
}
.ctx {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px 4px;
  min-height: 44px;
  box-sizing: border-box;
}
.stepper {
  flex: 1;
  display: flex;
  align-items: center;
  min-width: 0;
  background: var(--grid);
  border-radius: 12px;
}
.step {
  font: inherit;
  font-size: 1.5rem;
  line-height: 1;
  width: 44px;
  height: 38px;
  background: none;
  border: 0;
  color: var(--text-primary);
  cursor: pointer;
}
.step:disabled {
  color: var(--text-muted);
  opacity: 0.4;
}
.step-label {
  flex: 1;
  min-width: 0;
  font: inherit;
  font-size: 0.9rem;
  font-weight: 600;
  background: none;
  border: 0;
  color: var(--text-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  cursor: pointer;
}

.fresh {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
  font: inherit;
  font-size: 0.8rem;
  color: var(--text-secondary);
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 999px;
  padding: 7px 11px;
  cursor: pointer;
}
.fresh.wide {
  flex: 1;
  justify-content: center;
}
.fresh-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--verdict-safe-accent);
}
.fresh.stale .fresh-dot {
  background: var(--verdict-caution-accent);
}
.fresh.is-offline {
  cursor: default;
  color: var(--conf-low-fg);
}
.fresh.is-offline .fresh-dot {
  background: var(--text-muted);
}
.fresh-icon {
  display: inline-block;
}
.visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
}

.tabs {
  display: grid;
  grid-template-columns: 1.4fr 1fr 1fr;
  padding: 0 8px 4px;
}
.tab {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  min-height: 56px;
  font: inherit;
  background: none;
  border: 0;
  color: var(--text-muted);
  cursor: pointer;
}
.tab.active {
  color: var(--accent);
}
.tab.active::before {
  content: '';
  position: absolute;
  top: 0;
  left: 28%;
  right: 28%;
  height: 3px;
  border-radius: 0 0 3px 3px;
  background: var(--accent);
}
.tab-icon {
  width: 24px;
  height: 24px;
}
.tab-top {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 24px;
  color: var(--text-primary);
}
.tab-level {
  font-size: 1.15rem;
  font-weight: 700;
}
.tab-unit {
  font-size: 0.75rem;
  color: var(--text-secondary);
}
.tab-trend {
  font-size: 1rem;
}
.tab-label {
  font-size: 0.74rem;
  font-weight: 600;
}
.state-dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: var(--verdict-unknown-accent);
}
.state-dot.is-safe {
  background: var(--verdict-safe-accent);
}
.state-dot.is-caution,
.state-dot.is-approaching {
  background: var(--verdict-caution-accent);
}
.state-dot.is-unsafe {
  background: var(--verdict-unsafe-accent);
}
</style>
