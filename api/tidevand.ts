// Vercel serverless function: the page /tidevand (rewritten in vercel.json) as
// finished HTML, so search engines and AI crawlers can read today's water
// levels without running the app. The page itself is src/tide-pages/today.ts.
//
// Reads the conditions bundle through the site's own edge cache, like
// api/widget.ts, so it adds no Supabase egress. Runs unbundled in Node: imports
// need their ".js" extension.

import type { ConditionsBundle } from '../src/lib/rows.js'
import { todayPage } from '../src/tide-pages/today.js'

const SOURCE = process.env.WIDGET_SOURCE ?? 'https://www.xn--krtilmand-l8ai.dk/api/conditions'
const CACHE_SECONDS = 300

/* eslint-disable @typescript-eslint/no-explicit-any */
export default async function handler(_req: any, res: any) {
  res.setHeader('Content-Type', 'text/html; charset=utf-8')
  try {
    const upstream = await fetch(SOURCE, { headers: { Accept: 'application/json' } })
    if (!upstream.ok) throw new Error(`conditions ${upstream.status}`)
    const html = todayPage((await upstream.json()) as ConditionsBundle, Date.now())
    if (!html) throw new Error('no data for the page')
    // No stale-while-revalidate: on a quiet day the first visitor would get
    // yesterday's page.
    res.setHeader('Cache-Control', `public, max-age=0, s-maxage=${CACHE_SECONDS}`)
    res.status(200).send(html)
  } catch (err) {
    console.error('tidevand page failed:', err)
    // 503 tells search engines to keep what they have and come back.
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Retry-After', '600')
    res
      .status(503)
      .send(
        '<!doctype html><html lang="da"><meta charset="UTF-8"><meta name="viewport" content="width=device-width"><title>Tidevand ved Mandø</title>' +
          '<p>Vi kan ikke hente vandstanden lige nu. Prøv igen om lidt, eller se <a href="/">forsiden</a>.</p></html>',
      )
  }
}
