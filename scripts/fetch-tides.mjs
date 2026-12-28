// Fetch a year of high and low waters from DMI's tide table, for the page
// /tidevand-<year> (src/tide-pages/year.ts).
//
//   node scripts/fetch-tides.mjs 2028
//
// DMI publishes the table for the coming year around March. Values are cm from
// mean sea level, as in our own database; the page adds TIDE_ONLY_OFFSET_CM.
// Keyless, CC BY 4.0.

import { writeFileSync } from 'node:fs'

const year = Number(process.argv[2])
if (!Number.isInteger(year)) throw new Error('Usage: node scripts/fetch-tides.mjs <year>')

/** DMI tidewater station: Mandø. */
const STATION = '25346'
const API = 'https://opendataapi.dmi.dk/v2/oceanObs/collections/tidewater/items'

const seen = new Map()
for (let month = 0; month < 12; month++) {
  // A day extra on both sides: the page counts days in Danish time, the API in UTC.
  const from = new Date(Date.UTC(year, month, month === 0 ? 0 : 1)).toISOString()
  const to = new Date(Date.UTC(year, month + 1, month === 11 ? 2 : 1)).toISOString()
  const url = `${API}?stationId=${STATION}&datetime=${from}/${to}&limit=10000`
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${res.status} ${url}`)
  for (const { properties: p } of (await res.json()).features) {
    if (p.predictionType === 'maximum' || p.predictionType === 'minimum')
      seen.set(p.predictionTime, [p.predictionTime.slice(0, 16) + 'Z', p.predictionType === 'maximum' ? 'H' : 'L', Math.round(p.value)])
  }
}
const tides = [...seen.values()].sort((a, b) => a[0].localeCompare(b[0]))
for (let i = 1; i < tides.length; i++) {
  const gap = (Date.parse(tides[i][0]) - Date.parse(tides[i - 1][0])) / 3_600_000
  if (tides[i][1] === tides[i - 1][1] || gap > 9 || gap < 3) throw new Error(`Suspicious gap at ${tides[i]} (${gap} h)`)
}
const file = new URL(`../src/tide-pages/tides-${year}.json`, import.meta.url)
writeFileSync(file, `{"year":${year},"station":"${STATION}","tides":[\n${tides.map((t) => JSON.stringify(t)).join(',\n')}\n]}\n`)
console.log(`${tides.length} high and low waters, ${tides[0][0]} to ${tides.at(-1)[0]}`)
