<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { storeToRefs } from 'pinia'
import { useStatusStore } from '@/stores/status'
import { isApp, isDemoMode } from '@/lib/supabase'
import { useStatusBar } from '@/lib/statusBar'
import { fmtTime, localTimeMs, startOfNextLocalDay } from '@/lib/format'
import { findWindows } from '@/lib/tide'
import { STATIONS } from '@/lib/stations'
import { useFreshness } from '@/composables/useFreshness'
import { verdictTone } from '@/lib/verdictTone'
import { usePullToRefresh } from '@/composables/usePullToRefresh'
import LangSwitcher from '@/components/LangSwitcher.vue'
import DesignMenu from '@/components/DesignMenu.vue'
import FirstVisitNotice from '@/components/FirstVisitNotice.vue'
import DataPage from '@/pages/DataPage.vue'

// PROTOTYPE (/next): the front page's day view with its controls moved into a
// bottom dock within thumb reach. The dock holds one button per day (one tap
// to any day), a "now" button with the live level, and the freshness chip.
// Swiping left/right on the rows, or the button at the end of a day, moves to
// the next/previous day. The rows themselves are DataPage, embedded unchanged.

// `compact` (/next2): the dock is one row — freshness chip (left), a day
// dropdown showing the selected day (middle), "now" button (right) — instead
// of a row of day buttons. Swiping and the end-of-day button work as on /next.
// `tinted` (/next3, with compact): "now" takes the safety colour as its
// whole pill, refresh loses its dot (it turns amber when the data is old),
// and refresh + day picker share one quiet filled style.
// `front`: shown as the public front page at `/` (the visitor picked the new
// design): a "beta" badge instead of "prototype", the site footer instead of
// the prototype links.
const props = withDefaults(defineProps<{ compact?: boolean; tinted?: boolean; front?: boolean }>(), {
  compact: false,
  tinted: false,
  front: false,
})

const { t, locale } = useI18n()
const route = useRoute()
const store = useStatusStore()
const { statusByStation, readingsByStation, rules, loading, now, primaryStationId } = storeToRefs(store)

onMounted(() => store.start())

// --- Station and day: the same per-tab keys the current design uses, so
// both designs show the same station and day across a design switch or a
// reload. Like the current design, the site-wide station choice (and so
// /status) is left alone. ---
const STATION_KEY = 'dataPage.station'
const DAY_KEY = 'dataPage.day'
const savedStation = sessionStorage.getItem(STATION_KEY)
const stationId = ref<string>(
  STATIONS.some((s) => s.id === savedStation) ? (savedStation as string) : primaryStationId.value,
)
watch(stationId, (v) => sessionStorage.setItem(STATION_KEY, v))
const viewStatus = computed(() => statusByStation.value[stationId.value] ?? null)

// --- Days: same range as the front page's day picker (yesterday … +5). ---
const DAY_MIN = -1
const DAY_MAX = 5
const savedDay = Number(sessionStorage.getItem(DAY_KEY))
const dayOffset = ref(Number.isInteger(savedDay) && savedDay >= DAY_MIN && savedDay <= DAY_MAX ? savedDay : 0)
watch(dayOffset, (v) => sessionStorage.setItem(DAY_KEY, String(v)))
const dayRef = ref<InstanceType<typeof DataPage> | null>(null)
const mainEl = ref<HTMLElement | null>(null)

const DAY_MS = 24 * 60 * 60_000
function fmtDay(offset: number, opts: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(locale.value, { ...opts, timeZone: 'Europe/Copenhagen' }).format(
    now.value + offset * DAY_MS,
  )
}

const days = computed(() => {
  const out = []
  for (let o = DAY_MIN; o <= DAY_MAX; o++) {
    const top =
      o === 0
        ? t('common.today')
        : o === -1
          ? t('next.yesterday')
          : fmtDay(o, { weekday: 'short' }).replace(/\.$/, '')
    out.push({
      offset: o,
      top: top.charAt(0).toLocaleUpperCase(locale.value) + top.slice(1),
      date: fmtDay(o, { day: 'numeric' }).replace(/\.$/, ''),
      full: fmtDay(o, { weekday: 'long', day: 'numeric', month: 'long' }),
    })
  }
  return out
})

// Dropdown labels: short enough to fit the dock between the two chips.
const dayOptions = computed(() =>
  days.value.map((d) => {
    const o = d.offset
    const rel = o === 0 ? t('common.today') : o === 1 ? t('common.tomorrow') : o === -1 ? t('next.yesterday') : null
    return { value: o, label: rel ?? `${d.top} ${d.date}` }
  }),
)

const nextDayLabel = computed(() => {
  const o = dayOffset.value + 1
  if (o > DAY_MAX) return null
  const date = fmtDay(o, { weekday: 'short', day: 'numeric', month: 'short' })
  return o === 1 ? `${t('common.tomorrow')} · ${date}` : o === 0 ? `${t('common.today')} · ${date}` : date
})

const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

// Scroll so the first row of the day sits just under the sticky axis.
function scrollToRows(): void {
  const rows = document.querySelector<HTMLElement>('.page.embedded .rows')
  if (!rows) return window.scrollTo(0, 0)
  const axis = document.querySelector<HTMLElement>('.page.embedded .axis')
  const above = axis ? axis.offsetHeight + parseFloat(getComputedStyle(axis).top) : 0
  window.scrollTo(0, rows.getBoundingClientRect().top + window.scrollY - above - 8)
}

function goToDay(offset: number): void {
  const next = Math.min(DAY_MAX, Math.max(DAY_MIN, offset))
  const delta = next - dayOffset.value
  if (delta === 0) {
    // Re-tapping the current day: today → back to now, other days → top of the day.
    if (next === 0) dayRef.value?.jumpToNow(true)
    else scrollToRows()
    return
  }
  dayOffset.value = next
  // "Next" then means the first one on the day you moved to.
  stopFrom.value = next === 0 ? null : localTimeMs(now.value + next * DAY_MS, 0) - 1
  void nextTick(() => {
    if (next === 0) dayRef.value?.jumpToNow(false)
    else scrollToRows()
    if (!reduceMotion)
      mainEl.value?.animate(
        [
          { transform: `translateX(${delta > 0 ? 48 : -48}px)`, opacity: 0 },
          { transform: 'none', opacity: 1 },
        ],
        { duration: 200, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' },
      )
  })
}

function jumpToNow(): void {
  stopFrom.value = null
  dayOffset.value = 0
  void nextTick(() => dayRef.value?.jumpToNow(true))
}

// --- "Next crossing": the moments people most often scroll to, one tap
// away: when the road opens ("from") and the calculated last departure
// ("latest"). Each tap moves on to the following one; "now" starts over from
// the present. The windows come from the same engine as the coloured rows. ---
type Stop = { t: number; kind: 'from' | 'latest' }
const stops = computed<Stop[]>(() => {
  const s = viewStatus.value
  const r = rules.value
  if (!s || !r) return []
  const to = startOfNextLocalDay(now.value + DAY_MAX * DAY_MS)
  // A window already open now has its start in the past, so only its
  // deadline counts as "next". Scan past the last day so a window spanning
  // midnight gets its real deadline.
  // Same curve as the rows (measured first, then forecast), so the time on
  // the button is the time the table shows.
  const obs = (readingsByStation.value[stationId.value] ?? [])
    .map((x) => ({ t: Date.parse(x.observedAt), v: x.levelCm }))
    .filter((p) => Number.isFinite(p.t) && Number.isFinite(p.v))
    .sort((a, b) => a.t - b.t)
  const observed = (t: number): number | null => {
    if (obs.length === 0 || t < obs[0].t || t > obs[obs.length - 1].t) return null
    const i = obs.findIndex((p) => p.t >= t)
    if (obs[i].t === t || i === 0) return obs[i].v
    const a = obs[i - 1]
    const b = obs[i]
    return a.v + ((b.v - a.v) * (t - a.t)) / (b.t - a.t)
  }
  const levelFn = (t: number) => observed(t) ?? s.levelAt(t)
  const out: Stop[] = []
  for (const w of findWindows(levelFn, r, localTimeMs(now.value, 0), to + 8 * 60 * 60_000)) {
    if (w.deadline <= w.start) continue
    out.push({ t: w.start, kind: 'from' }, { t: w.deadline, kind: 'latest' })
  }
  return out.filter((x) => x.t > now.value && x.t <= to).sort((x, y) => x.t - y.t)
})
// Jump to the first stop after this time; null = after "now".
const stopFrom = ref<number | null>(null)
const nextStop = computed<Stop | null>(() => {
  const after = stopFrom.value ?? now.value
  return stops.value.find((x) => x.t > after) ?? null
})
// Another station has other windows: start over from now.
watch(stationId, () => (stopFrom.value = null))

function localDayOffset(t: number): number {
  const ymd = (ms: number) =>
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Copenhagen' }).format(ms).split('-').map(Number)
  const [a, b] = [ymd(now.value), ymd(t)]
  return Math.round((Date.UTC(b[0], b[1] - 1, b[2]) - Date.UTC(a[0], a[1] - 1, a[2])) / DAY_MS)
}

const nextStopLabel = computed(() => {
  const x = nextStop.value
  if (x === null) return null
  const time = fmtTime(x.t, locale.value)
  const o = localDayOffset(x.t)
  const day = o === 0 ? t('common.today') : o === 1 ? t('common.tomorrow') : fmtDay(o, { weekday: 'long' })
  // Another day than the one on screen: say which, briefly.
  const short = o === dayOffset.value ? null : o === 1 ? t('common.tomorrow') : fmtDay(o, { weekday: 'short' }).replace(/\.$/, '')
  return {
    kind: x.kind,
    time,
    day: short,
    aria: t(x.kind === 'from' ? 'next.stop.fromAria' : 'next.stop.latestAria', { when: `${day} ${time}` }),
  }
})

function jumpToStop(): void {
  const x = nextStop.value
  if (x === null) return
  const t = x.t
  const o = Math.min(DAY_MAX, Math.max(DAY_MIN, localDayOffset(t)))
  stopFrom.value = t
  if (o !== dayOffset.value) {
    const delta = o - dayOffset.value
    dayOffset.value = o
    if (!reduceMotion)
      void nextTick(() =>
        mainEl.value?.animate(
          [
            { transform: `translateX(${delta > 0 ? 48 : -48}px)`, opacity: 0 },
            { transform: 'none', opacity: 1 },
          ],
          { duration: 200, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' },
        ),
      )
  }
  void nextTick(() => dayRef.value?.scrollToTime(t, !reduceMotion))
}

// Keep the active day button in view if the strip ever overflows.
const chipsEl = ref<HTMLElement | null>(null)
watch(dayOffset, () =>
  nextTick(() => chipsEl.value?.querySelector('.day.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })),
)

// --- Swipe left/right on the content to change day. The rows follow the
// finger, and a label at the screen edge names the day you'd land on; it
// fills in once letting go will switch. Past the first/last day the rows
// only stretch a little (rubber band) and no label shows. Vertical
// scrolling and taps are left alone: any real up/down movement locks the
// gesture to scrolling, and a swipe starts only after a dead zone of clearly
// sideways travel (nobody scrolls in a perfectly straight line).
// Only a drag that reaches the arm distance switches, however fast: a quick
// short flick used to count too and changed the day by accident. ---
// Travel past the dead zone before letting go switches day: 120 + 24 = 144 px
// of finger, about 40 % of a phone's width. Long on purpose, so there is
// room to read the edge label, watch it fill, and drag back to cancel.
const SWIPE_ARM_PX = 120
// A drag counts as sideways only when it is clearly sideways: at least this
// many times further across than up or down. A diagonal thumb scroll stays
// a scroll.
const SIDEWAYS_RATIO = 2
// Sideways travel before a swipe starts. The rows don't move inside it, and
// they start from 0 once past it, so nothing jumps.
const SWIPE_DEAD_PX = 24
// Up/down travel that makes the gesture a scroll, unless it is already
// clearly sideways.
const SCROLL_LOCK_PX = 10
const dragX = ref(0) // finger travel; + = towards the previous day
const dragging = ref(false)

const dragDir = computed<1 | -1 | 0>(() => (dragX.value < 0 ? 1 : dragX.value > 0 ? -1 : 0))
const dragAllowed = computed(() => {
  const target = dayOffset.value + dragDir.value
  return dragDir.value !== 0 && target >= DAY_MIN && target <= DAY_MAX
})
const dragProgress = computed(() => (dragAllowed.value ? Math.min(1, Math.abs(dragX.value) / SWIPE_ARM_PX) : 0))
const armed = computed(() => dragProgress.value >= 1)
// The edge label is fully in view by a third of the way, so it can be read
// well before letting go would do anything; its fill then shows how close.
const hintIn = computed(() => Math.min(1, dragProgress.value * 3))
// The rows move with the finger, damped; much more damped where there's no day.
const shownX = computed(() => dragX.value * (dragAllowed.value || dragX.value === 0 ? 0.55 : 0.15))

function hintFor(dir: 1 | -1) {
  const d = days.value.find((x) => x.offset === dayOffset.value + dir)
  return d ? `${d.top} ${d.date}` : ''
}
const prevHint = computed(() => hintFor(-1))
const nextHint = computed(() => hintFor(1))

let sx = 0
let sy = 0
let tracking = false
let lock: 'x' | 'y' | null = null
let wasArmed = false

function settleBack(): void {
  const from = shownX.value
  dragging.value = false
  dragX.value = 0
  if (from !== 0 && !reduceMotion)
    mainEl.value?.animate([{ transform: `translateX(${from}px)` }, { transform: 'none' }], {
      duration: 180,
      easing: 'ease-out',
    })
}

function onTouchStart(e: TouchEvent): void {
  if (e.touches.length !== 1) return
  const el = e.target as HTMLElement
  tracking = !el.closest?.('input, select, textarea, .no-swipe, .dock')
  lock = null
  wasArmed = false
  sx = e.touches[0].clientX
  sy = e.touches[0].clientY
}
function onTouchMove(e: TouchEvent): void {
  if (!tracking || e.touches.length !== 1) return
  const dx = e.touches[0].clientX - sx
  const dy = e.touches[0].clientY - sy
  const ax = Math.abs(dx)
  const ay = Math.abs(dy)
  if (lock === null) {
    const sideways = ax >= ay * SIDEWAYS_RATIO
    if (ay >= SCROLL_LOCK_PX && !sideways) lock = 'y'
    else if (ax >= SWIPE_DEAD_PX && sideways) lock = 'x'
    else return // still inside the dead zone: undecided
    if (lock === 'y') return
  }
  if (lock !== 'x') return
  if (e.cancelable) e.preventDefault() // no vertical scroll while dragging sideways
  dragging.value = true
  dragX.value = Math.sign(dx) * Math.max(0, ax - SWIPE_DEAD_PX)
  if (armed.value && !wasArmed) navigator.vibrate?.(8)
  wasArmed = armed.value
}
function onTouchEnd(): void {
  if (!tracking) return
  tracking = false
  if (lock !== 'x') return
  if (dragAllowed.value && armed.value) {
    const dir = dragDir.value
    dragging.value = false
    dragX.value = 0
    goToDay(dayOffset.value + dir)
  } else {
    settleBack()
  }
}

// One-time nudge after the rows first appear, so it's visible that the
// page can be swiped: the rows slide a little left with tomorrow's label
// peeking in, then settle back. Per page load; nothing is stored.
let nudged = false
function nudge(): void {
  if (nudged || reduceMotion || dayOffset.value >= DAY_MAX) return
  nudged = true
  const peak = -SWIPE_ARM_PX * 0.45 // label in view, fill under half: a hint, not a near-switch
  const t0 = performance.now()
  const step = (t: number) => {
    if (tracking) return void (dragX.value = 0) // the user got there first
    const p = Math.min(1, (t - t0) / 1100)
    // up over the first 40 %, hold briefly, ease back
    const k = p < 0.35 ? Math.sin((p / 0.35) * (Math.PI / 2)) : p < 0.55 ? 1 : Math.cos(((p - 0.55) / 0.45) * (Math.PI / 2))
    dragX.value = peak * k
    if (p < 1) requestAnimationFrame(step)
    else dragX.value = 0
  }
  requestAnimationFrame(step)
}
watch(
  () => !!viewStatus.value && !!rules.value,
  (ok) => ok && setTimeout(nudge, 900),
  { immediate: true },
)

// --- Freshness + refresh (one implementation with the front page) ---
const { freshness, checkForNew } = useFreshness(viewStatus, now)

// The refresh result goes in a toast above the dock, not into the chip, so
// the chip keeps its size and nothing in the dock shifts. Same toast for the
// chip and for pull-to-refresh.
type Toast = { text: string; kind: 'ok' | 'same' | 'err' }
const toast = ref<Toast | null>(null)
let toastTimer: ReturnType<typeof setTimeout> | undefined
function showToast(text: string, kind: Toast['kind']): void {
  toast.value = { text, kind }
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => (toast.value = null), kind === 'err' ? 5000 : 3000)
}
onBeforeUnmount(() => clearTimeout(toastTimer))

async function checkWithToast(): Promise<void> {
  const before = viewStatus.value?.lastObservedAt ?? null
  await checkForNew()
  if (store.error) return showToast(t('next.toast.failed'), 'err')
  const after = viewStatus.value?.lastObservedAt ?? null
  if (after !== null && after !== before) showToast(t('next.toast.updated', { age: freshness.value?.short ?? '' }), 'ok')
  else showToast(t('data.checkedNoNew'), 'same')
}

// The icon turns one full, eased revolution per tap. If the check takes
// longer it keeps turning, and when it's done it finishes the turn it's on,
// so it always comes to rest upright instead of snapping back.
const chipBusy = ref(false)
const freshIconEl = ref<SVGSVGElement | null>(null)
const SPIN_MS = 750
async function onChip(): Promise<void> {
  if (chipBusy.value) return
  chipBusy.value = true
  const spin = reduceMotion
    ? null
    : freshIconEl.value?.animate([{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }], {
        duration: SPIN_MS,
        iterations: Infinity,
        easing: 'cubic-bezier(0.45, 0, 0.25, 1)',
      })
  try {
    await checkWithToast()
  } finally {
    if (spin) {
      const elapsed = Number(spin.currentTime ?? 0)
      spin.effect?.updateTiming({ iterations: Math.max(1, Math.ceil(elapsed / SPIN_MS)) })
      await spin.finished.catch(() => {})
    }
    chipBusy.value = false
  }
}

const { pullPx, ready, refreshing } = usePullToRefresh(checkWithToast)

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
// Prototype URLs only: on the public front page `?offline=1` does nothing.
const simulateOffline = computed(() => !props.front && route.query.offline === '1')
const loadedAt = ref<number | null>(null)
watch(readingsByStation, () => (loadedAt.value = Date.now()))
const offline = computed(() => simulateOffline.value || !online.value || !!store.error)

// --- Live level on the "now" button. ---
const nowInfo = computed(() => {
  const s = viewStatus.value
  if (!s || s.currentLevelCm === null) return null
  const v = Math.round(s.currentLevelCm)
  return { text: `${v > 0 ? '+' : ''}${v}`, rising: s.rising, state: s.state }
})
const nowTone = computed(() => verdictTone(nowInfo.value?.state))

// Opened from the home screen ("Add to Home Screen"), not in the browser.
// `navigator.standalone` is the iPhone's own flag; the media query covers
// Android and desktop installs. The phone app counts too: no browser around it
// either. Read once: it can't change while open.
const homeScreen =
  isApp ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true ||
  window.matchMedia('(display-mode: standalone)').matches
// Safari on iPhone/iPad, in a browser tab. Only Safari puts a strip of the
// page's own colour under the page, which reads as the dock's bottom padding.
// Chrome, Firefox and Edge on iOS use the same engine and a "Safari" token,
// but no "Version/" (Edge has one, so it is excluded by name), and put their
// own toolbar there instead. iPadOS reports a Mac, so check touch too.
const ua = navigator.userAgent
const iosSafari =
  !homeScreen &&
  (/iP(hone|od|ad)/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) &&
  /Version\/[\d.]+.*Safari\//.test(ua) &&
  !/CriOS|FxiOS|EdgiOS|OPiOS|GSA\//.test(ua)
if (isApp) useStatusBar()
</script>

<template>
  <div
    class="shell"
    :class="{ compact: props.compact, tinted: props.tinted, 'home-screen': homeScreen, 'ios-safari': iosSafari, 'in-app': isApp }"
    @touchstart.passive="onTouchStart"
    @touchmove="onTouchMove"
    @touchend.passive="onTouchEnd"
    @touchcancel.passive="settleBack"
  >
    <div v-if="pullPx > 0 || refreshing" class="ptr" :style="{ height: pullPx + 'px' }" role="status">
      <svg class="ptr-icon" :class="{ spin: refreshing, ready }" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.34-5.66" /><path d="M20 4v4.5h-4.5" /></svg>
    </div>

    <!-- Title on its own line (never wrapped by the buttons), the menus on
         the line below, as on the current design. -->
    <header class="top">
      <div class="brand-wrap">
        <component :is="props.front ? 'h1' : 'span'" class="brand">{{ t('app.title') }}</component>
        <span class="proto">{{ props.front ? t('design.beta') : t('next.prototype') }}</span>
      </div>
      <div v-if="!isApp" class="top-right">
        <DesignMenu />
        <LangSwitcher />
      </div>
    </header>

    <FirstVisitNotice />

    <!-- The page opens scrolled to "now", so in the app this row comes first and stays in view. -->
    <div class="stations" :class="{ stuck: isApp, 'beside-menu': isApp }">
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
    </div>

    <p v-if="isDemoMode" class="banner demo">{{ t('demo.banner') }}</p>
    <p v-if="offline" class="banner offline" role="status">
      <strong>{{ t('next.offline.title') }}</strong>
      {{ t('next.offline.body', { time: loadedAt ? fmtTime(loadedAt, locale) : '—' }) }}
      <template v-if="simulateOffline">
        <br />
        <RouterLink :to="route.path" replace class="exit-test">{{ t('next.offline.exitTest') }}</RouterLink>
      </template>
    </p>

    <div v-if="loading && !viewStatus" class="card skeleton" aria-busy="true"></div>

    <main
      v-else-if="viewStatus && rules"
      ref="mainEl"
      class="views"
      :style="shownX ? { transform: `translateX(${shownX}px)` } : undefined"
    >
      <DataPage ref="dayRef" embedded v-model:station-id="stationId" v-model:day-offset="dayOffset">
        <template #after-rows>
          <button v-if="nextDayLabel" type="button" class="continue" @click="goToDay(dayOffset + 1)">
            <span class="continue-lbl">{{ t('next.continueTo') }}</span>
            <span class="continue-day">{{ nextDayLabel }}</span>
            <span class="continue-arrow" aria-hidden="true">→</span>
          </button>
        </template>
      </DataPage>

      <footer v-if="props.front" class="foot muted">
        <p>{{ t('footer.disclaimer') }}</p>
        <p>
          {{ t('footer.official') }}
          <a href="https://oplev.esbjerg.dk/oplev-naturen/ved-vandet/mandoe" target="_blank" rel="noopener">Esbjerg Kommune</a>
          ·
          <a href="https://www.dmi.dk/vandstand/" target="_blank" rel="noopener">DMI vandstand</a>
          ·
          <a href="https://mandoebussen.dk" target="_blank" rel="noopener">Mandøbussen</a>
        </p>
      </footer>
      <footer v-else class="foot muted">
        <p>{{ t('footer.disclaimer') }}</p>
        <p>
          <RouterLink to="/">{{ t('next.backToCurrent') }}</RouterLink>
          ·
          <RouterLink :to="{ path: route.path, query: { offline: '1' } }">{{ t('next.tryOffline') }}</RouterLink>
        </p>
      </footer>
    </main>

    <!-- Swipe feedback: the day you'd land on, sliding in from the edge. -->
    <div
      v-if="prevHint"
      class="swipe-hint prev"
      :class="{ armed: armed && dragDir === -1 }"
      :style="{
        opacity: dragDir === -1 ? hintIn : 0,
        transform: `translate(${(dragDir === -1 ? hintIn - 1 : -1) * 40}px, -50%)`,
      }"
      aria-hidden="true"
    >
      <span class="swipe-fill" :style="{ transform: `scaleX(${dragDir === -1 ? dragProgress : 0})` }"></span>
      <svg class="swipe-arrow" viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3.5 5.5 8l4.5 4.5" /></svg><span>{{ prevHint }}</span>
    </div>
    <div
      v-if="nextHint"
      class="swipe-hint next"
      :class="{ armed: armed && dragDir === 1 }"
      :style="{
        opacity: dragDir === 1 ? hintIn : 0,
        transform: `translate(${(dragDir === 1 ? 1 - hintIn : 1) * 40}px, -50%)`,
      }"
      aria-hidden="true"
    >
      <span class="swipe-fill" :style="{ transform: `scaleX(${dragDir === 1 ? dragProgress : 0})` }"></span>
      <span>{{ nextHint }}</span><svg class="swipe-arrow" viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3.5 10.5 8 6 12.5" /></svg>
    </div>

    <nav class="dock" :aria-label="t('next.dockLabel')">
      <div class="toast-slot" role="status" aria-live="polite">
        <Transition name="toast">
          <div v-if="toast" :key="toast.text + toast.kind" class="toast" :class="'is-' + toast.kind">
            <svg v-if="toast.kind !== 'err'" class="toast-icon" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M3.5 8.5l3 3 6-7" />
            </svg>
            <svg v-else class="toast-icon" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M8 4v5M8 11.6v.1" />
            </svg>
            {{ toast.text }}
          </div>
        </Transition>
      </div>
      <!-- Floats above the dock on the right, so the dock row keeps its room;
           steps aside while a refresh toast is showing. -->
      <div class="stop-slot">
        <Transition name="toast">
          <button
            v-if="nextStopLabel && !toast"
            type="button"
            class="stop"
            :class="'is-' + nextStopLabel.kind"
            :aria-label="nextStopLabel.aria"
            :title="nextStopLabel.aria"
            @click="jumpToStop()"
          >
            <svg v-if="nextStopLabel.kind === 'from'" class="stop-icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8h9M8.5 4.5 12 8l-3.5 3.5" /></svg>
            <svg v-else class="stop-icon" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="5.5" /><path d="M8 5v3l2 1.4" /></svg>
            <span class="stop-lbl">{{ t(nextStopLabel.kind === 'from' ? 'next.stop.from' : 'next.stop.latest') }}</span>
            <span v-if="nextStopLabel.day" class="stop-day">{{ nextStopLabel.day }}</span>
            <span class="mono stop-time">{{ nextStopLabel.time }}</span>
          </button>
        </Transition>
      </div>
      <div class="ctx" :class="{ swapped: props.compact }">
        <button
          v-if="nowInfo"
          type="button"
          class="now"
          :class="props.tinted ? 'tone-' + nowTone : undefined"
          :aria-label="t('data.jumpToNow')"
          @click="jumpToNow()"
        >
          <span v-if="!props.tinted" class="state-dot" :class="'is-' + nowInfo.state" aria-hidden="true"></span>
          <span class="now-lbl">{{ t('data.nowLabel') }}</span>
          <span class="mono now-level">{{ nowInfo.text }}</span>
          <span class="now-unit">cm</span>
          <span v-if="nowInfo.rising !== null" class="now-trend" aria-hidden="true">{{
            nowInfo.rising ? '↗' : '↘'
          }}</span>
        </button>
        <span v-else class="now-gap"></span>


        <label v-if="props.compact" class="day-pick">
          <span class="visually-hidden">{{ t('data.selectDay') }}</span>
          <select :value="dayOffset" @change="goToDay(Number(($event.target as HTMLSelectElement).value))">
            <option v-for="d in dayOptions" :key="d.value" :value="d.value">{{ d.label }}</option>
          </select>
          <svg class="day-pick-chev" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6l4 4 4-4" /></svg>
        </label>

        <RouterLink
          v-if="simulateOffline"
          :to="route.path"
          replace
          class="fresh is-offline"
          :title="t('next.offline.exitTest')"
        >
          <span class="fresh-dot" aria-hidden="true"></span>{{ t('next.offline.chipTest') }}
        </RouterLink>
        <span v-else-if="offline" class="fresh is-offline">
          <span class="fresh-dot" aria-hidden="true"></span>{{ t('next.offline.chip') }}
        </span>
        <button
          v-else-if="freshness"
          type="button"
          class="fresh"
          :class="{ stale: !freshness.fresh }"
          :title="t('common.refresh')"
          :aria-busy="chipBusy"
          @click="onChip()"
        >
          <span v-if="!props.tinted" class="fresh-dot" aria-hidden="true"></span>
          <span class="fresh-age">{{ freshness.short }}</span>
          <svg ref="freshIconEl" class="fresh-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.34-5.66" /><path d="M20 4v4.5h-4.5" /></svg>
          <span class="visually-hidden">{{ t('common.refresh') }}</span>
        </button>
      </div>

      <div v-if="!props.compact" ref="chipsEl" class="days" role="tablist" :aria-label="t('data.selectDay')">
        <button
          v-for="d in days"
          :key="d.offset"
          type="button"
          role="tab"
          class="day"
          :class="{ active: d.offset === dayOffset, today: d.offset === 0, past: d.offset < 0 }"
          :aria-selected="d.offset === dayOffset"
          :aria-label="d.full"
          @click="goToDay(d.offset)"
        >
          <span class="day-top">{{ d.top }}</span>
          <span class="day-date mono">{{ d.date }}</span>
        </button>
      </div>
    </nav>
  </div>
</template>

<style scoped>
.stations.stuck {
  position: sticky;
  top: var(--clock, 0px);
  z-index: 11;
  display: flex;
  align-items: center;
  gap: 8px;
  order: -1;
  height: 56px;
  margin: 0 -16px;
  padding: 0 16px;
  background: var(--page);
}
.stuck .seg {
  flex: 1;
  min-width: 0;
  margin-bottom: 0;
}
.stuck .seg-btn {
  flex: 1 1 auto;
  padding: 7px 6px;
  font-size: 0.85rem;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.stuck ~ * {
  --stuck: calc(var(--clock, 0px) + 56px);
}
.shell {
  max-width: 640px;
  margin: 0 auto;
  /* The rows slide sideways on a day change or swipe. Without clipping, the
     part pushed past the screen edge widens the page and phones zoom out
     for a moment. `clip`, not `hidden`, so the sticky axis keeps working. */
  overflow-x: clip;
  /* Room for the dock (now/freshness row + day buttons) and the floating
     "next crossing" pill above it, so nothing hides under them. */
  padding: 12px 16px calc(172px + max(var(--safe-area-inset-bottom, 0px), env(safe-area-inset-bottom, 0px)));
  min-height: 100vh;
}
.shell.in-app {
  display: flex;
  flex-direction: column;
  padding-top: var(--clock);
}
.shell.in-app > * {
  flex: none;
}
.shell.in-app .ptr {
  order: -2;
}
.shell.compact {
  /* Dock row + the floating "next crossing" pill above it. */
  padding-bottom: calc(124px + max(var(--safe-area-inset-bottom, 0px), env(safe-area-inset-bottom, 0px)));
}



.top {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
  margin-bottom: 12px;
}
.brand-wrap {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 8px;
}
.brand {
  margin: 0;
  font-weight: 700;
  font-size: 1.15rem;
  line-height: 1.2;
  letter-spacing: -0.01em;
  /* Never broken over lines; on very narrow screens the badge moves below. */
  white-space: nowrap;
}
/* Phones: Design menu on the left, language at the right edge, on the line
   under the title. Wider screens: title left, both menus together right. */
.top-right {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  align-self: stretch;
}
@media (min-width: 560px) {
  .top {
    flex-direction: row;
    justify-content: space-between;
    align-items: center;
  }
  .top-right {
    align-self: auto;
    justify-content: flex-end;
  }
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
.banner.demo {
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

.views {
  /* Vertical scrolling stays with the browser; sideways is the day swipe. */
  touch-action: pan-y;
}

/* --- Swipe feedback --- */
.swipe-hint {
  position: fixed;
  top: 45%;
  z-index: 15;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 10px 14px;
  font-size: 0.95rem;
  font-weight: 700;
  line-height: 1.2;
  white-space: nowrap;
  color: var(--text-primary);
  background: var(--surface);
  border: 1px solid var(--border-strong);
  border-radius: 999px;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.18);
  pointer-events: none;
  overflow: hidden;
  isolation: isolate;
  transition:
    background-color 0.12s,
    color 0.12s,
    scale 0.12s;
}
.swipe-hint.prev {
  left: 10px;
}
.swipe-hint.next {
  right: 10px;
}
/* Fills from the side you're dragging towards as the drag nears the switch
   point; drag back and it empties again. */
.swipe-fill {
  position: absolute;
  inset: 0;
  z-index: -1;
  background: var(--accent);
  opacity: 0.2;
  transform-origin: right center;
}
.swipe-hint.prev .swipe-fill {
  transform-origin: left center;
}
.swipe-hint.armed .swipe-fill {
  opacity: 0;
}
.swipe-hint.armed {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--surface);
  scale: 1.08;
}
.swipe-arrow {
  display: block;
  flex-shrink: 0;
  width: 16px;
  height: 16px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2.2;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.foot {
  margin-top: 20px;
}
.foot p {
  margin: 0 0 6px;
}

/* --- End-of-day: carry on into the next day --- */
.continue {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  margin: 12px 0 4px;
  padding: 14px 16px;
  font: inherit;
  text-align: left;
  color: var(--text-primary);
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 12px;
  cursor: pointer;
}
.continue-lbl {
  font-size: 0.85rem;
  color: var(--text-secondary);
}
.continue-day {
  flex: 1;
  font-weight: 600;
}
.continue-arrow {
  font-size: 1.2rem;
  color: var(--accent);
}

/* --- Pull to refresh --- */
.ptr {
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
}
/* Drawn arrow (not the ⟳ character, whose glyph isn't centred in its
   box and so wobbled when rotated): it turns about its own centre. */
.ptr-icon,
.fresh-icon {
  display: block;
  flex-shrink: 0;
  fill: none;
  stroke: currentColor;
  stroke-width: 2.4;
  stroke-linecap: round;
  stroke-linejoin: round;
  transform-origin: 50% 50%;
}
.ptr-icon {
  width: 20px;
  height: 20px;
  color: var(--text-muted);
  transition: transform 0.15s;
}
.ptr-icon.ready {
  transform: rotate(180deg);
  color: var(--accent);
}
.ptr-icon.spin {
  animation: spin 0.8s linear infinite;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

/* --- Dock --- */
/* Same colour as the page background, which is what the browser's own
   bottom bar takes (and the dark theme-color), so the dock runs into it.
   Rounded top corners and a soft shadow keep its edge readable over rows. */
.dock {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 20;
  max-width: 640px;
  margin: 0 auto;
  background: var(--page);
  border: 1px solid var(--border);
  border-bottom: 0;
  border-radius: 20px 20px 0 0;
  box-shadow: 0 -6px 20px rgba(0, 0, 0, 0.12);
  padding-top: 2px;
  /* The home-indicator inset is generous; the dock can sit partly in it. */
  padding-bottom: max(2px, calc(max(var(--safe-area-inset-bottom, 0px), env(safe-area-inset-bottom, 0px)) - 16px));
}
.ctx,
.days {
  max-width: 640px;
  margin: 0 auto;
  box-sizing: border-box;
}
.ctx {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 12px 6px;
}
/* Compact: refresh on the left, "now" on the right (thumb side), and the
   row alone fills the dock. */
.ctx.swapped {
  flex-direction: row-reverse;
  padding: 6px 12px 2px;
}
/* Bottom padding depends on what sits under the page:
   - Safari (iOS, in a tab): its own strip in the page's colour, which already
     reads as padding. Equal padding here made the space below look bigger
     than above, so none.
   - Any other browser (Chrome/Firefox on iOS, Android, desktop): their own
     toolbar or the window edge, often with rounded corners. Pad the same as
     above the buttons (2 px dock + 6 px row on top, 6 px + 2 px row below),
     plus the inset if the toolbar hides on scroll.
   - Home-screen app: the home indicator, below. */
.shell.compact .dock {
  padding-bottom: max(6px, calc(max(var(--safe-area-inset-bottom, 0px), env(safe-area-inset-bottom, 0px)) - 8px));
}
.shell.compact.ios-safari .dock {
  padding-bottom: 0;
}
/* Home-screen app (iPhone "Add to Home Screen"): there is no Safari strip, so
   the dock reaches the screen edge and the buttons would sit on the home
   indicator. Clear it there. The inset (34 px on Face ID iPhones) is more than
   the indicator needs; 8 px of it can sit behind the buttons. */
.shell.compact.home-screen .dock {
  padding-bottom: max(8px, calc(max(var(--safe-area-inset-bottom, 0px), env(safe-area-inset-bottom, 0px)) - 8px));
}
.ctx.swapped .now {
  padding: 4px 12px;
}
.ctx.swapped .fresh {
  padding: 0 10px;
}

/* Native select (the phone's own picker), styled as a pill with the
   selected day showing. */
.day-pick {
  position: relative;
  flex: 1;
  min-width: 0;
  display: flex;
}
/* The select is the 44 px tap area; its 40 px pill is drawn behind it,
   since a select can't take an outward ::after like the buttons. */
.day-pick::before {
  content: '';
  position: absolute;
  inset: calc((var(--tap-h) - var(--pill-h)) / 2) 0;
  background: var(--grid);
  border-radius: 999px;
  pointer-events: none;
}
.day-pick select {
  position: relative;
  flex: 1;
  min-width: 0;
  min-height: var(--tap-h);
  appearance: none;
  -webkit-appearance: none;
  font: inherit;
  font-size: 0.9rem;
  font-weight: 700;
  text-align: center;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--text-primary);
  background: transparent;
  border: 0;
  border-radius: 999px;
  padding: 0 26px 0 12px;
  cursor: pointer;
}
.day-pick-chev {
  position: absolute;
  right: 10px;
  top: 50%;
  width: 14px;
  height: 14px;
  margin-top: -7px;
  pointer-events: none;
  fill: none;
  stroke: var(--text-secondary);
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}

/* Dock buttons: drawn at --pill-h, tappable at --tap-h via an invisible
   ::after that reaches 2 px past each edge. */
.dock {
  --pill-h: 40px;
  --tap-h: 44px;
  /* Controls, not text: a long press here shouldn't start a text selection
     or the copy/translate menu. */
  -webkit-user-select: none;
  user-select: none;
  -webkit-touch-callout: none;
  -webkit-tap-highlight-color: transparent;
}
.now,
.fresh {
  position: relative;
}
.now::after,
.fresh::after {
  content: '';
  position: absolute;
  inset: calc((var(--pill-h) - var(--tap-h)) / 2);
}
.fresh::after {
  /* ::after is placed from inside the 1 px border. */
  inset: calc((var(--pill-h) - var(--tap-h)) / 2 - 1px);
}
.now {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: var(--pill-h);
  font: inherit;
  color: var(--text-primary);
  background: var(--grid);
  border: 0;
  border-radius: 999px;
  padding: 4px 14px 4px 12px;
  cursor: pointer;
}
.now-lbl {
  font-size: 0.8rem;
  font-weight: 600;
  color: var(--text-secondary);
  margin-right: 2px;
}
.now-level {
  font-size: 1.05rem;
  font-weight: 700;
}
.now-unit {
  font-size: 0.75rem;
  color: var(--text-secondary);
}
.now-trend {
  font-size: 0.95rem;
}
.now-gap {
  flex: 1;
}

/* "Next crossing" stop: a pill floating above the dock; the icon takes
   the safety colour of what it points at (green opens, amber = last call). */
.stop-slot {
  position: absolute;
  left: 0;
  right: 0;
  bottom: calc(100% + 10px);
  max-width: 640px;
  margin: 0 auto;
  box-sizing: border-box;
  display: flex;
  justify-content: flex-end;
  padding: 0 12px;
  pointer-events: none;
}
.stop {
  pointer-events: auto;
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
  min-height: var(--pill-h);
  font: inherit;
  color: var(--text-primary);
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 999px;
  padding: 0 13px 0 11px;
  cursor: pointer;
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.14);
}
.stop::after {
  content: '';
  position: absolute;
  inset: calc((var(--pill-h) - var(--tap-h)) / 2);
}
.stop-icon {
  width: 15px;
  height: 15px;
  fill: none;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.stop.is-from .stop-icon {
  stroke: var(--verdict-safe-accent);
}
.stop.is-latest .stop-icon {
  stroke: var(--verdict-caution-accent);
}
.stop-lbl,
.stop-day {
  font-size: 0.8rem;
  font-weight: 600;
  color: var(--text-secondary);
}
.stop-time {
  font-size: 0.9rem;
  font-weight: 700;
}

.fresh {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
  min-height: var(--pill-h);
  box-sizing: border-box;
  font: inherit;
  font-size: 0.8rem;
  color: var(--text-secondary);
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 999px;
  padding: 0 11px;
  cursor: pointer;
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
a.fresh.is-offline {
  cursor: pointer;
  text-decoration: none;
}
.exit-test {
  font-weight: 600;
}
.fresh.is-offline {
  cursor: default;
  color: var(--conf-low-fg);
}
.fresh.is-offline .fresh-dot {
  background: var(--text-muted);
}
.fresh-age {
  /* Digits don't change width as the minutes tick over. */
  font-variant-numeric: tabular-nums;
}
.fresh-icon {
  width: 14px;
  height: 14px;
}

/* --- Refresh toast: floats just above the dock, never moves it --- */
.toast-slot {
  position: absolute;
  left: 0;
  right: 0;
  bottom: calc(100% + 10px);
  display: flex;
  justify-content: center;
  padding: 0 16px;
  pointer-events: none;
}
.toast {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  max-width: 100%;
  padding: 10px 16px;
  font-size: 0.88rem;
  font-weight: 600;
  color: var(--surface);
  background: var(--text-primary);
  border-radius: 999px;
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.25);
}
.toast-icon {
  flex-shrink: 0;
  width: 16px;
  height: 16px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2.2;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.toast.is-ok .toast-icon {
  stroke: var(--verdict-safe-accent);
}
.toast.is-err {
  background: var(--verdict-caution-bg);
  color: var(--verdict-caution-fg);
  border: 1px solid var(--verdict-caution-bd);
}
.toast-enter-active,
.toast-leave-active {
  transition:
    opacity 0.18s ease,
    transform 0.18s ease;
}
.toast-enter-from,
.toast-leave-to {
  opacity: 0;
  transform: translateY(8px);
}
.visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
}

/* One button per day: one tap to any day, the selected one filled. */
.days {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: minmax(44px, 1fr);
  gap: 4px;
  padding: 2px 8px 4px;
  overflow-x: auto;
  scrollbar-width: none;
}
.days::-webkit-scrollbar {
  display: none;
}
.day {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 1px;
  min-height: 52px;
  font: inherit;
  color: var(--text-secondary);
  background: none;
  border: 0;
  border-radius: 12px;
  cursor: pointer;
  white-space: nowrap;
}
.day-top {
  font-size: 0.72rem;
  font-weight: 600;
}
.day-date {
  font-size: 1.05rem;
  font-weight: 700;
  color: var(--text-primary);
}
.day.past {
  opacity: 0.7;
}
.day.today .day-top {
  color: var(--accent);
}
.day.active {
  background: var(--accent);
  color: var(--surface);
  opacity: 1;
}
.day.active .day-top,
.day.active .day-date {
  color: var(--surface);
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
/* --- Press feedback for the dock and "continue" buttons ---
   Press: the button shrinks a little and darkens, quickly.
   Release: it springs back with a slight overshoot.
   (iOS only applies :active when a touchstart listener sits on an
   ancestor; .shell has one for the swipe.) */
.now,
.fresh,
.day-pick,
.day,
.continue {
  transition:
    transform 0.32s cubic-bezier(0.34, 1.56, 0.64, 1),
    background-color 0.2s ease;
}
.now:active,
.fresh:active,
.day-pick:active,
.day:active,
.continue:active {
  transform: scale(0.94);
  transition:
    transform 0.08s ease-out,
    background-color 0.08s ease-out;
}
.continue:active {
  transform: scale(0.98);
}
.now:active,
.continue:active {
  background: color-mix(in srgb, var(--grid), var(--text-primary) 12%);
}
.fresh:active {
  background: color-mix(in srgb, var(--surface), var(--text-primary) 10%);
}
.day:not(.active):active {
  background: var(--grid);
}
.day-pick::before {
  transition: background-color 0.2s ease;
}
.day-pick:active::before {
  background: color-mix(in srgb, var(--grid), var(--text-primary) 12%);
  transition-duration: 0.08s;
}

/* The site-wide select:focus outline: not on the day picker. While its
   picker is open the pill stays a shade darker instead. */
.day-pick select:focus {
  outline: none;
}
.day-pick:focus-within::before {
  background: color-mix(in srgb, var(--grid), var(--text-primary) 8%);
}
@media (prefers-reduced-motion: reduce) {
  .now,
  .fresh,
  .day-pick,
  .day,
  .continue {
    transition: background-color 0.1s;
  }
  .now:active,
  .fresh:active,
  .day-pick:active,
  .day:active,
  .continue:active {
    transform: none;
  }
}
/* --- /next3 (tinted) --- */
/* Refresh: same quiet filled pill as the day picker; amber when old. */
.shell.tinted .fresh {
  background: var(--grid);
  border-color: transparent;
}
.shell.tinted .fresh.stale {
  background: var(--verdict-caution-bg);
  border-color: var(--verdict-caution-bd);
  color: var(--verdict-caution-fg);
}
.shell.tinted .fresh:active {
  background: color-mix(in srgb, var(--grid), var(--text-primary) 12%);
}
.shell.tinted .fresh.stale:active {
  background: color-mix(in srgb, var(--verdict-caution-bg), var(--verdict-caution-fg) 14%);
}
/* "Now": the whole pill carries the safety colour. */
.shell.tinted .now {
  --tone-bg: var(--verdict-unknown-bg);
  --tone-bd: var(--verdict-unknown-bd);
  --tone-fg: var(--verdict-unknown-fg);
  background: var(--tone-bg);
  box-shadow: inset 0 0 0 1px var(--tone-bd);
  color: var(--tone-fg);
}
.shell.tinted .now.tone-safe {
  --tone-bg: var(--verdict-safe-bg);
  --tone-bd: var(--verdict-safe-bd);
  --tone-fg: var(--verdict-safe-fg);
}
.shell.tinted .now.tone-caution {
  --tone-bg: var(--verdict-caution-bg);
  --tone-bd: var(--verdict-caution-bd);
  --tone-fg: var(--verdict-caution-fg);
}
.shell.tinted .now.tone-unsafe {
  --tone-bg: var(--verdict-unsafe-bg);
  --tone-bd: var(--verdict-unsafe-bd);
  --tone-fg: var(--verdict-unsafe-fg);
}
.shell.tinted .now .now-lbl,
.shell.tinted .now .now-unit {
  color: inherit;
  opacity: 0.8;
}
.shell.tinted .now:active {
  background: color-mix(in srgb, var(--tone-bg), var(--tone-fg) 14%);
}
</style>
