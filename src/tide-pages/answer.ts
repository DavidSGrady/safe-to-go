import { fmtTime } from '../lib/format.js'
import type { StationView } from '../lib/stationView.js'
import { dayStart } from '../next/clock.js'
import { fmtDate, list, upperFirst } from './layout.js'

/**
 * Today's crossing windows as one text, for search engines: on /tidevand and in
 * the section below the front page. Never "yes, you can drive now": Google shows
 * its own copy for days (on 2026-12-30 one at least 38 hours old), so the text
 * names the day and the hour it was calculated, and an old copy reads as old.
 *
 * Null when there is nothing fresh to calculate from.
 */
export function todayAnswer(view: StationView, now: number): string | null {
  const start = dayStart(now)
  const end = dayStart(start + 36 * 3_600_000)
  const { crossingMinutes, bufferMinutes } = view.rules
  const lead = (crossingMinutes + bufferMinutes) * 60_000
  if (view.status.forecastStale || end + lead > view.weatherUntil) return null

  const windows = view.windows.filter((w) => w.start < end && w.until > start)
  // The last one may run past the end of the forecast; then there is no last departure to name.
  if (windows.some((w) => w.deadline === null || w.deadline + lead > view.weatherUntil)) return null

  const date = fmtDate(now, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
  const at = (t: number): string =>
    `${t < start || t >= end ? `${fmtDate(t, { weekday: 'long' })} ` : ''}kl. ${fmtTime(t, 'da')}`
  const spans = windows.map((w) => `fra ${at(w.start)} med sidste afgang ${at(w.deadline as number)}`)
  const answer =
    spans.length > 0
      ? `${upperFirst(date)} kan Låningsvejen efter beregningen køres ${list(spans)}.`
      : `${upperFirst(date)} er der ingen beregnede tidsrum, hvor Låningsvejen kan køres.`
  return `${answer} Beregnet kl. ${fmtTime(now, 'da')} ud fra DMI's prognose for Ribe Kammersluse. Vinden kan ændre tiderne, så se den målte vandstand, lige før du kører.`
}
