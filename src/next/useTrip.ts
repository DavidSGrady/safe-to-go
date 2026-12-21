import { computed, ref, watch } from 'vue'
import { STATIONS } from '@/lib/stations'
import type { Crossing, Crossings } from './useCrossings'

/**
 * One planned trip, there and back, each leg a crossing window. The trip is
 * written to this device only when the visitor taps "save", and only so the
 * page can say next time whether the forecast has moved it. Nothing is sent.
 */

const KEY = 'next.trip'
const MIN = 60_000
/** Smaller shifts are noise: windows are found on a five-minute grid. */
const MOVED_MS = 8 * MIN
/** Shortest visit worth planning when out and home share one window. */
const MIN_STAY_MS = 60 * MIN

export type Direction = 'island' | 'mainland'
export type LegName = 'out' | 'home'
interface Span {
  start: number
  deadline: number
}
interface SavedTrip {
  station: string
  direction: Direction
  out: Span
  home: Span
  savedAt: number
}

export interface Leg {
  name: LegName
  /** What the forecast says now; null when the saved window is no longer in it. */
  window: Crossing | null
  /** Window to show: today's version, or the saved times for one already behind us. */
  span: Span
  /** Last departure to show. Earlier than the window's own when home is in the same window. */
  latest: number
  state: 'open' | 'ahead' | 'passed' | 'gone'
  change: { key: 'same' | 'earlier' | 'later' | 'opensLater' | 'opensEarlier'; by: number } | null
}

const isSpan = (v: unknown): v is Span =>
  !!v && Number.isFinite((v as Span).start) && Number.isFinite((v as Span).deadline)

function read(): SavedTrip | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as SavedTrip | null
    if (
      v &&
      STATIONS.some((s) => s.id === v.station) &&
      (v.direction === 'island' || v.direction === 'mainland') &&
      isSpan(v.out) &&
      isSpan(v.home) &&
      Number.isFinite(v.savedAt)
    )
      return v
  } catch {
    // Unreadable or no storage: no saved trip.
  }
  return null
}
function write(v: SavedTrip | null): void {
  try {
    if (v) localStorage.setItem(KEY, JSON.stringify(v))
    else localStorage.removeItem(KEY)
  } catch {
    // Private mode: the trip lasts for this visit.
  }
}

const span = (w: Span): Span => ({ start: w.start, deadline: w.deadline })

export function useTrip(model: Crossings) {
  const { upcoming, crossings, days, now, live, stationId, crossingMs, status, levelAt } = model

  const stored = read()
  // A trip is over once its way home is; then the page starts on a new one.
  const saved = ref<SavedTrip | null>(stored && stored.home.deadline > Date.now() - 60 * MIN ? stored : null)
  if (stored && !saved.value) write(null)
  if (saved.value) stationId.value = saved.value.station

  const direction = ref<Direction>(saved.value?.direction ?? 'island')
  /** Choices made on this visit, before saving. */
  const picked = ref<{ out: Span | null; home: Span | null }>({ out: null, home: null })

  /** The same tide in the newest forecast: the window that overlaps most with the one we knew. */
  function match(s: Span): Crossing | null {
    let best: Crossing | null = null
    let most = 0
    for (const w of crossings.value) {
      const overlap = Math.min(w.deadline, s.deadline) - Math.max(w.start, s.start)
      if (overlap > most) {
        most = overlap
        best = w
      }
    }
    return best
  }

  /** Enough daylight left in the window to cross in it, not just a last glimpse of sun. */
  const inDaylight = (w: Crossing): boolean =>
    days.value.some(
      (d) => Math.min(w.deadline, d.set) - Math.max(w.start, now.value, d.rise) >= crossingMs.value + 15 * MIN,
    )
  /** Longest possible time away, from the first crossing out to the last one home. */
  const stayFor = (out: Span, home: Span): number =>
    home.deadline - (Math.max(out.start, now.value) + crossingMs.value)

  /** First crossing out with some daylight in it, home the same day if there is time for it. */
  const suggestion = computed<{ out: Crossing; home: Crossing } | null>(() => {
    const list = upcoming.value
    // Someone on the island wants the first way off it; a trip there can wait for daylight.
    const out = (direction.value === 'island' && list.find((w) => inDaylight(w))) || list[0]
    if (!out) return null
    return { out, home: homeFor(out) }
  })
  function homeFor(out: Crossing): Crossing {
    const later = upcoming.value.filter((w) => w.start > out.start)
    // Off the island and back again is rarely one tide's errand.
    if (direction.value === 'mainland') return later[0] ?? out
    const day = days.value.find((d) => out.deadline >= d.start && out.deadline < d.end)
    const sameDay = day && later.find((w) => w.start < day.end && w.start >= day.start)
    if (sameDay) return sameDay
    // No later window that day: home in the same one if that leaves an hour or more.
    if (stayFor(out, out) > 60 * MIN || later.length === 0) return out
    return later[0]
  }

  function legFor(name: LegName, s: Span): Leg {
    const w = match(s)
    const deadline = w?.deadline ?? s.deadline
    if (deadline < now.value) return { name, window: w, span: w ? span(w) : s, latest: deadline, state: 'passed', change: null }
    if (!w) {
      // Only gone if the forecast reaches that far and says so.
      const known = levelAt(s.start) !== null && levelAt(s.deadline) !== null
      return { name, window: null, span: s, latest: s.deadline, state: known ? 'gone' : 'ahead', change: null }
    }
    const open = w.start <= now.value && live.value?.phase === 'go'
    return { name, window: w, span: span(w), latest: w.deadline, state: open ? 'open' : 'ahead', change: changeFor(s, w) }
  }
  function changeFor(s: Span, w: Crossing): Leg['change'] {
    // Another gauge has other times; that isn't the forecast moving.
    if (!saved.value || saved.value.station !== stationId.value) return null
    const last = w.deadline - s.deadline
    if (Math.abs(last) >= MOVED_MS) return { key: last < 0 ? 'earlier' : 'later', by: Math.abs(last) }
    const first = w.start - s.start
    if (w.start > now.value && Math.abs(first) >= MOVED_MS)
      return { key: first > 0 ? 'opensLater' : 'opensEarlier', by: Math.abs(first) }
    // "Unchanged" means something only once a newer forecast has had its say.
    const run = status.value?.forecastGeneratedAt ?? null
    return run !== null && run > saved.value.savedAt ? { key: 'same', by: 0 } : null
  }

  const legs = computed<{ out: Leg; home: Leg } | null>(() => {
    if (!status.value) return null
    const s = suggestion.value
    const outSpan = saved.value?.out ?? picked.value.out ?? s?.out
    if (!outSpan) return null
    const out = legFor('out', outSpan)
    const homeSpan =
      saved.value?.home ?? picked.value.home ?? (out.window ? homeFor(out.window) : s?.home) ?? outSpan
    const home = legFor('home', homeSpan)
    // Both in one window: leaving at its last departure would mean no way back.
    if (out.state !== 'passed' && out.window && out.window.start === home.window?.start)
      out.latest = home.latest - crossingMs.value - MIN_STAY_MS
    return { out, home }
  })

  const sameWindow = computed(() => !!legs.value?.out.window && legs.value.out.window.start === legs.value.home.window?.start)
  /** One window, and no longer time for both ways. */
  const tooShort = computed(
    () => sameWindow.value && !!legs.value && legs.value.out.state !== 'passed' && legs.value.out.latest < Math.max(now.value, legs.value.out.span.start),
  )
  // An unsaved choice that has passed is no longer a plan.
  watch(now, () => {
    if (!saved.value && picked.value.out && picked.value.out.deadline < now.value) picked.value = { out: null, home: null }
  })

  /** Windows a leg can be moved to. Home can't be before out. */
  function optionsFor(name: LegName): Crossing[] {
    const out = legs.value?.out
    return name === 'out' || !out ? upcoming.value : upcoming.value.filter((w) => w.start >= out.span.start)
  }

  /** Returns true when a new way out also forced another way home. */
  function pick(name: LegName, w: Crossing): boolean {
    const l = legs.value
    const keepsHome = name === 'home' || (!!l && l.home.span.start > w.start)
    const next = {
      out: name === 'out' ? span(w) : l ? l.out.span : null,
      home: name === 'home' ? span(w) : l && keepsHome ? l.home.span : span(homeFor(w)),
    }
    picked.value = next
    // Changing a saved trip saves the change: it is still the trip they asked us to keep.
    if (saved.value && next.out && next.home) store(next.out, next.home)
    return !keepsHome
  }
  function store(out: Span, home: Span): void {
    saved.value = { station: stationId.value, direction: direction.value, out, home, savedAt: now.value }
    write(saved.value)
  }
  function save(): void {
    if (legs.value) store(legs.value.out.span, legs.value.home.span)
  }
  let removed: SavedTrip | null = null
  function remove(): void {
    removed = saved.value
    saved.value = null
    picked.value = { out: null, home: null }
    write(null)
  }
  function undoRemove(): void {
    if (!removed) return
    saved.value = removed
    write(removed)
  }
  function setDirection(d: Direction): void {
    direction.value = d
    if (saved.value) {
      saved.value = { ...saved.value, direction: d }
      write(saved.value)
    }
  }

  /** Stretches between the two legs when nobody gets across. */
  const closures = computed(() => {
    const l = legs.value
    if (!l?.out.window || !l.home.window) return []
    const list = crossings.value.filter((w) => w.start >= l.out.span.start && w.start <= l.home.span.start)
    return list.slice(1).map((w, i) => ({ from: list[i].deadline, to: w.start }))
  })
  const stay = computed(() => (legs.value ? stayFor(legs.value.out.span, legs.value.home.span) : 0))

  return { saved, legs, direction, closures, stay, sameWindow, tooShort, optionsFor, pick, save, remove, undoRemove, setDirection }
}
