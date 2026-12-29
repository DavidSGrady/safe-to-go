import { fmtTime } from '../lib/format.js'
import { TIDE_ONLY_OFFSET_CM } from '../lib/tide.js'
import { dayStart } from '../next/clock.js'
import { fmtDate, page, TABLE_NOTE, tideTable, upperFirst, type Tide } from './layout.js'

/**
 * /tidevand-<year>: DMI's tide table for Mandø as HTML, made at build time from
 * tides-<year>.json. High and low water only, never crossing times: without the
 * weather those are too often wrong.
 */

export interface TideYear {
  year: number
  /** [UTC time, 'H' | 'L', cm from mean sea level], as DMI publishes them. */
  tides: Array<[string, string, number]>
}

export function yearPage({ year, tides }: TideYear): string {
  const all: Tide[] = tides.map(([t, type, cm]) => ({ t: Date.parse(t), high: type === 'H', cm: cm + TIDE_ONLY_OFFSET_CM, kind: 'forecast' }))
  const months = Array.from({ length: 12 }, (_, month) => {
    const days = []
    for (let d = 1; new Date(Date.UTC(year, month, d)).getUTCMonth() === month; d++) {
      const start = dayStart(Date.UTC(year, month, d, 12))
      const end = dayStart(start + 36 * 3_600_000)
      days.push({ label: `${upperFirst(fmtDate(start, { weekday: 'short' }))} ${d}.`, tides: all.filter((x) => x.t >= start && x.t < end) })
    }
    const name = fmtDate(Date.UTC(year, month, 15), { month: 'long' })
    return { name, days }
  })

  const body = `<p>Tidspunkter for højvande og lavvande ved Mandø hver dag i ${year}, fra DMI's tidevandstabel. Brug den til at vælge dag. Hvornår vejen kan køres, afhænger også af vinden og kan først beregnes, når DMI's prognose når så langt, cirka fem dage før.</p>
<p><a class="button" href="/tidevand">Tidevand i dag og de næste dage</a></p>
<ul class="months">
${months.map((m) => `<li><a href="#${m.name}">${upperFirst(m.name)}</a></li>`).join('\n')}
</ul>
${months
  .map((m) => `<h2 id="${m.name}">Tidevand ved Mandø i ${m.name} ${year}</h2>\n${tideTable('Klokkeslæt og vandstand i cm', m.days, (ms) => fmtTime(ms, 'da'))}`)
  .join('\n')}
<h2>Sådan læser du tabellen</h2>
<p>${TABLE_NOTE}</p>
<p>Klokkeslættene er dansk tid, med sommertid om sommeren. DMI's egen tabel bruger normaltid hele året, så om sommeren er deres klokkeslæt en time tidligere. 0 cm er nulpunktet i DVR90. DMI's trykte tabel måler fra det laveste tidevand, så deres tal er højere.</p>
<p>Kilde: <a href="https://ocean.dmi.dk/tides/${year}/Mando.pdf" rel="noopener">DMI's tidevandstabel for Mandø ${year}</a>, <a href="https://www.dmi.dk/friedata/dokumentation/terms-of-use" rel="noopener">DMI's frie data</a> (CC BY 4.0), omregnet af os. Uden garanti.</p>
<p><a href="/">Kan man køre til Mandø nu?</a></p>`

  return page({
    path: `/tidevand-${year}`,
    title: `Tidevand Mandø ${year}: tidevandstabel dag for dag`,
    description: `Højvande og lavvande ved Mandø for hver dag i ${year}, i dansk tid og med sommertid. Fra DMI's tidevandstabel.`,
    heading: `Tidevand ved Mandø ${year}`,
    crumb: `Tidevandstabel ${year}`,
    body,
  })
}
