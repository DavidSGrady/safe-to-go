import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { Crossings, Day } from './useCrossings'

/** The part of a crossing window that falls on one day, from now on. */
export interface Slot {
  key: number
  /** Where it starts and stops on this day (ms). */
  start: number
  end: number
  /** "Nu", "Snart" or a time; null when it carries on from the day before. */
  from: string | null
  /** The last departure; null when the data ends before the window does. */
  to: string | null
  /** The level at the last departure, in cm. */
  toLevel: string
  /** Set when the last departure is on a later day: its name, "torsdag". */
  toDay: string
  /** The whole day is open: no times to give. */
  allDay: boolean
  /** DMI's weather forecast doesn't reach this far, or doesn't reach the end of it. */
  unsure: boolean
  /** Runs over from a day that already gave its last departure. */
  repeat: boolean
}

export interface PlanDay {
  day: Day
  slots: Slot[]
  /** What to write when there are no slots: a message key. */
  empty: 'nv.none' | 'nv.noMore' | 'nv.noForecastDay'
}

/**
 * The list and the calendar are two drawings of this. It follows the headline:
 * if the water measured now is too high for the window the forecast says we're
 * in, that window isn't offered.
 */
export function usePlan(model: Crossings) {
  const { t } = useI18n()
  const { days, crossings, now, live, weatherUntil, levelAt, time, dayLabel, signed } = model

  const plan = computed<PlanDay[]>(() => {
    const phase = live.value?.phase
    const windows = crossings.value
      .filter((w) => w.deadline > now.value)
      .filter((w) => w.start > now.value || phase === 'go' || phase === 'soon')
      // Where the data ends with the road still open, the window stops with it.
      .map((w) => ({ ...w, until: w.openEnded ? w.end : w.deadline }))

    return days.value.map((day) => {
      const dawn = Math.max(day.start, now.value)
      const slots = windows
        .filter((w) => w.start < day.end && w.until > dawn)
        .map((w): Slot => {
          const current = w.start <= now.value
          const starts = w.start >= day.start || day.offset === 0
          // Today counts as all day only if the end is too far off to be about today.
          const allDay =
            w.until >= day.end &&
            (w.start <= day.start || (day.offset === 0 && current)) &&
            (day.offset > 0 || w.until > day.end + 12 * 3_600_000)
          const named = !allDay && !w.openEnded
          return {
            key: w.start,
            start: Math.max(w.start, dawn),
            end: Math.min(w.until, day.end),
            from: !starts ? null : !current ? time(w.start) : t(phase === 'soon' ? 'nv.soon' : 'nv.now'),
            to: named ? time(w.deadline) : null,
            toLevel: named ? signed(levelAt(w.deadline) ?? NaN) : '',
            toDay: named && w.deadline >= day.end ? dayLabel(w.deadline) : '',
            allDay,
            unsure: (named ? w.deadline : Math.min(w.until, day.end)) > weatherUntil.value,
            // Said the day before, unless that day was open all day.
            repeat: !starts && !allDay && w.start >= day.start - 86_400_000 && w.until - Math.max(w.start, now.value) < 36 * 3_600_000,
          }
        })
      const hadEarlier = day.offset === 0 && crossings.value.some((w) => w.deadline > day.start && w.deadline <= now.value)
      // "No times" is a forecast; without one, say so.
      const noForecast = levelAt(day.end - 3_600_000) === null
      return { day, slots, empty: noForecast ? 'nv.noForecastDay' : hadEarlier ? 'nv.noMore' : 'nv.none' }
    })
  })
  const anyUnsure = computed(() => plan.value.some((d) => d.slots.some((s) => s.unsure)))
  return { plan, anyUnsure }
}
