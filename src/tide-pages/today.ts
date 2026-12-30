import { fmtTime } from '../lib/format.js'
import type { ConditionsBundle } from '../lib/rows.js'
import { stationView, type StationView } from '../lib/stationView.js'
import { dayStart } from '../next/clock.js'
import { todayAnswer } from './answer.js'
import { dayLabel, fmtDate, list, page, signed, TABLE_NOTE, TIDE_YEAR, tideTable, upperFirst, type Tide } from './layout.js'

/**
 * /tidevand: today's high and low water at Mandø and when the road can be
 * driven, as finished HTML. It answers "tidevand Mandø i dag"; whether you can
 * drive right now stays the front page's job, because this page may sit open or
 * in a search engine's cache.
 */

const MANDO = '9007101'
/** The front page's own station, and the one Esbjerg Kommune's limit is for. */
const RIBE = '9006701'

const MIN = 60_000
const HOUR = 3_600_000
const DAYS = 7
/** Weather moves the turn of the tide. Look this far around DMI's table time. */
const SEARCH_MS = 2.5 * HOUR
const STEP_MS = 10 * MIN
const FRESH_MS = 90 * MIN

const time = (ms: number): string => fmtTime(ms, 'da')

/** High and low waters as they are measured and forecast, found around the ones in DMI's table. */
export function tidesFrom(view: StationView): Tide[] {
  const out: Tide[] = []
  for (const p of view.predictions) {
    if (p.predictionType === '10minutes') continue
    const high = p.predictionType === 'maximum'
    const at = Date.parse(p.predictedAt)
    if (at > view.weatherUntil) {
      const cm = view.status.levelAt(at)
      if (cm !== null) out.push({ t: at, high, cm: Math.round(cm), kind: 'table' })
      continue
    }
    const near: Array<{ t: number; cm: number }> = []
    const first = Math.ceil((at - SEARCH_MS) / STEP_MS) * STEP_MS
    for (let t = first; t <= Math.min(at + SEARCH_MS, view.weatherUntil); t += STEP_MS) {
      const cm = view.levelAt(t)
      if (cm !== null) near.push({ t, cm: Math.round(cm) })
    }
    if (near.length === 0) continue
    const cm = near.reduce((m, x) => (high ? Math.max(m, x.cm) : Math.min(m, x.cm)), near[0].cm)
    // The gauge runs dry at low tide and shows the same number for a while: take the middle.
    const same = near.filter((x) => x.cm === cm)
    const t = same[Math.floor((same.length - 1) / 2)].t
    out.push({ t, high, cm, kind: view.last && t <= view.last.t ? 'measured' : 'forecast' })
  }
  return out.sort((a, b) => a.t - b.t)
}

export function todayPage(bundle: ConditionsBundle, now: number): string | null {
  const mando = stationView(bundle, MANDO, now)
  const ribe = stationView(bundle, RIBE, now)
  if (!mando || !ribe) return null

  const starts = [dayStart(now)]
  for (let i = 0; i < DAYS; i++) starts.push(dayStart(starts[i] + 36 * HOUR))
  const tides = tidesFrom(mando)
  const days = starts.slice(0, DAYS).map((start, i) => {
    const date = fmtDate(start, { day: 'numeric', month: 'short' })
    const name = i === 0 ? 'I dag' : i === 1 ? 'I morgen' : upperFirst(fmtDate(start, { weekday: 'long' }))
    return { start, end: starts[i + 1], label: name, date, tides: tides.filter((x) => x.t >= start && x.t < starts[i + 1]) }
  })
  const today = days[0].tides
  if (today.length === 0) return null

  const times = (high: boolean): string => list(today.filter((x) => x.high === high).map((x) => time(x.t)))
  const sentence = [
    times(true) && `højvande ved Mandø kl. ${times(true)}`,
    times(false) && `lavvande kl. ${times(false)}`,
  ].filter(Boolean).join(' og ')
  const longDate = fmtDate(now, { day: 'numeric', month: 'long', year: 'numeric' })

  const level = (name: string, v: StationView): string => {
    if (!v.last || now - v.last.t > FRESH_MS) return `<div><dt>${name}</dt><dd>–<small>Ingen ny måling</small></dd></div>`
    const trend = v.status.rising === null ? '' : v.status.rising ? ', stiger' : ', falder'
    return `<div><dt>${name}</dt><dd>${signed(v.last.cm)} cm<small>Målt kl. ${time(v.last.t)}${trend}</small></dd></div>`
  }

  // Only as far as DMI's weather forecast reaches: from the tide table alone,
  // a last departure is too often wrong to be put in a list.
  const lead = (ribe.rules.crossingMinutes + ribe.rules.bufferMinutes) * MIN
  const windows = ribe.windows.filter((w) => w.until > now && w.deadline !== null && w.deadline + lead <= ribe.weatherUntil)
  const windowRows = days
    .filter((d) => d.end <= ribe.weatherUntil)
    .map((d) => {
      const items = windows.filter((w) => w.start < d.end && (w.start >= d.start || d === days[0]))
      const head = `<th scope="row">${dayLabel(d)}</th>`
      if (items.length === 0) return `<tr>${head}<td colspan="2">${d === days[0] ? 'Ikke flere tidsrum' : 'Ingen tidsrum'}</td></tr>`
      // Named when it isn't the row's own day: many windows run past midnight.
      const day = (t: number): string => (t < d.start || t >= d.end ? ` <small>${fmtDate(t, { weekday: 'long' })}</small>` : '')
      return items
        .map((w, i) => {
          const end = w.deadline as number
          return `<tr${i > 0 ? ' class="more"' : ''}>${i > 0 ? '<td></td>' : head}<td>${time(w.start)}${day(w.start)}</td><td>${time(end)}${day(end)}</td></tr>`
        })
        .join('\n')
    })
    .join('\n')

  const provisional = days.some((d) => d.tides.some((x) => x.kind === 'table'))
  const stale = ribe.status.forecastStale || mando.status.forecastStale

  const answer = todayAnswer(ribe, now)

  const body = `<p class="soft">${upperFirst(fmtDate(now, { weekday: 'long' }))} den ${longDate}, opdateret kl. ${time(now)}</p>
<p>I dag er der ${sentence}.</p>
<div class="card">
<dl class="now">
${level('Vandstand ved Mandø', mando)}
${level('Ribe Kammersluse', ribe)}
</dl>
<a class="button" href="/">Kan man køre til Mandø nu?</a>
</div>
${stale ? '<p class="card">DMI\'s prognose er ikke blevet opdateret den seneste time, så tiderne kan være forkerte.</p>' : ''}
<h2>Hvornår kan man køre til Mandø?</h2>
${answer ? `<p>${answer}</p>` : ''}
${windowRows ? `<table class="go">
<caption>Beregnede tidsrum på Låningsvejen</caption>
<thead><tr><th scope="col">Dag</th><th scope="col">Kan køres fra</th><th scope="col">Sidste afgang</th></tr></thead>
<tbody>
${windowRows}
</tbody>
</table>
<p class="soft">Tiderne er vejledende og uden garanti. Se den målte vandstand på <a href="/">forsiden</a>.</p>` : '<p>Vi mangler DMI\'s prognose lige nu og kan ikke beregne tidsrum.</p>'}
<h2>Højvande og lavvande de næste dage</h2>
${tideTable('Vandstand ved Mandø i cm', days, time)}
<p class="soft">Tallene er målt eller fra DMI's prognose, som regner vind og lufttryk med.${provisional ? ` De grå tal ligger længere fremme, end prognosen når, og er foreløbige. ${TABLE_NOTE}` : ''}</p>
<p><a href="/tidevand-${TIDE_YEAR}">Tidevandstabel for Mandø for hele ${TIDE_YEAR}</a></p>
<h2>Højvande på Låningsvejen og Ebbevejen</h2>
<p>I bil kører du ad Låningsvejen fra Vester Vedsted. Den bliver oversvømmet ved højvande. Esbjerg Kommunes vejledning er, at det er sikkert at køre, når vandstanden ved Ribe Kammersluse er under +50 cm.</p>
<p>Ebbevejen er den gamle rute over havbunden længere mod syd. Den må private biler ikke bruge.</p>
<h2>Hvor kommer tallene fra?</h2>
<p>Målinger og tidevand kommer fra <a href="https://www.dmi.dk/friedata/dokumentation/terms-of-use" rel="noopener">DMI's frie data</a> (CC BY 4.0). Prognosen er den, DMI viser på dmi.dk. Vi har beregnet tidsrummene. 0 cm er nulpunktet i DVR90, som Danmarks kort også måler højder fra. DMI's trykte tidevandstabeller bruger et andet nulpunkt, så deres tal er højere.</p>`

  return page({
    path: '/tidevand',
    title: `Tidevand Mandø i dag, ${longDate}: højvande og lavvande`,
    description: `${upperFirst(fmtDate(now, { day: 'numeric', month: 'long' }))}: ${sentence}. Se vandstanden, og hvornår man kan køre til Mandø de næste dage. Tal fra DMI.`,
    heading: 'Tidevand ved Mandø i dag',
    crumb: 'Tidevand i dag',
    body,
  })
}
