// Vercel serverless function: what the phone widgets show (see src/lib/widget.ts).
//
// Small on purpose: a widget extension has little memory and is refreshed often,
// so it gets about 5 KB instead of the 440 KB conditions bundle. It reads that
// bundle through the site's own edge cache, so it adds no Supabase egress.
//
// `api/*.ts` runs unbundled in Node: everything imported from here, and
// everything those files import, needs its ".js" extension.

import type { ConditionsBundle } from '../src/lib/rows.js'
import { widgetFeed } from '../src/lib/widget.js'

const SOURCE = process.env.WIDGET_SOURCE ?? 'https://www.xn--krtilmand-l8ai.dk/api/conditions'
const DEFAULT_STATION = '9006701'
const CACHE_SECONDS = 120

/* eslint-disable @typescript-eslint/no-explicit-any */
export default async function handler(req: any, res: any) {
  try {
    const station = new URL(req.url ?? '/', 'http://x').searchParams.get('station') ?? DEFAULT_STATION
    const upstream = await fetch(SOURCE, { headers: { Accept: 'application/json' } })
    if (!upstream.ok) throw new Error(`conditions ${upstream.status}`)
    const feed = widgetFeed((await upstream.json()) as ConditionsBundle, station, Date.now())
    if (!feed) {
      res.setHeader('Cache-Control', 'no-store')
      res.status(404).json({ error: 'Unknown station or no data' })
      return
    }
    // No stale-while-revalidate: an old feed would start from an old "now".
    res.setHeader('Cache-Control', `public, max-age=0, s-maxage=${CACHE_SECONDS}`)
    res.status(200).json(feed)
  } catch (err) {
    console.error('widget feed failed:', err)
    res.setHeader('Cache-Control', 'no-store')
    res.status(502).json({ error: String(err) })
  }
}
