import { TIDE_ONLY_OFFSET_CM } from '../lib/tide.js'

/**
 * Shared frame for the pages search engines can read without JavaScript:
 * /tidevand (made per request by api/tidevand.ts) and /tidevand-<year> (made at
 * build time by seo/plugin.ts). Danish only, like the rest of the indexed copy.
 *
 * Runs unbundled in Node on Vercel: imports need their ".js" extension.
 */

export const SITE = 'https://www.xn--krtilmand-l8ai.dk'
/** The table linked from the other pages. Add next year's with scripts/fetch-tides.mjs. */
export const TIDE_YEAR = 2027
const TZ = 'Europe/Copenhagen'

export function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

export function signed(cm: number): string {
  const v = Math.round(cm)
  return v > 0 ? `+${v}` : v < 0 ? `−${-v}` : '0'
}

export function fmtDate(ms: number, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat('da-DK', { timeZone: TZ, ...options }).format(ms)
}

export const upperFirst = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1)

/** "a, b og c" */
export function list(items: string[]): string {
  return items.length < 2 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} og ${items[items.length - 1]}`
}

export interface Tide {
  t: number
  high: boolean
  cm: number
  /** Already measured, forecast with weather, or the tide table alone. */
  kind: 'measured' | 'forecast' | 'table'
}

export const TABLE_NOTE =
  `Tidevandstabellen kender ikke vejret. Vi har lagt ${TIDE_ONLY_OFFSET_CM} cm til DMI's tal, fordi vandet ved Mandø i gennemsnit står så meget højere end tabellen. ` +
  'Kraftig vind kan flytte vandet meget mere end det, både i højde og tid.'

interface Page {
  path: string
  title: string
  description: string
  heading: string
  crumb: string
  body: string
}

const CSS = `
:root{color-scheme:light dark;--page:light-dark(#f7f8f6,#101513);--surface:light-dark(#fcfcfb,#171d1a);--text:light-dark(#1b2b2e,#e4eae5);--soft:light-dark(#4c5c56,#aab7b0);--line:light-dark(#e2e6e1,#26302a);--accent:light-dark(#0f6e66,#4cb2a4);--on-accent:light-dark(#fff,#0d1412)}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%;scroll-behavior:smooth}
body{max-width:640px;margin:0 auto;padding:8px 16px 48px;font:16px/1.55 'IBM Plex Sans',system-ui,sans-serif;color:var(--text);background:var(--page)}
a{color:var(--accent)}
.back{display:inline-flex;align-items:center;min-height:44px;font-weight:600;text-decoration:none}
h1{margin:8px 0 2px;font-size:1.75rem;line-height:1.2;letter-spacing:-.01em}
h2{margin:36px 0 8px;font-size:1.2rem;line-height:1.3}
p{margin:0 0 12px}
.soft{color:var(--soft);font-size:.9rem}
.card{margin:16px 0;padding:16px;background:var(--surface);border:1px solid var(--line);border-radius:18px}
.now{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin:0 0 12px}
.now dt{color:var(--soft);font-size:.9rem}
.now dd{margin:0;font-size:1.75rem;font-weight:600;line-height:1.25;font-variant-numeric:tabular-nums}
.now dd small{display:block;color:var(--soft);font-size:.85rem;font-weight:400}
.button{display:flex;align-items:center;justify-content:center;min-height:48px;padding:8px 16px;border-radius:12px;background:var(--accent);color:var(--on-accent);font-weight:600;text-align:center;text-decoration:none}
table{width:100%;table-layout:fixed;border-collapse:collapse;font-variant-numeric:tabular-nums}
caption{padding:0 0 6px;text-align:left;color:var(--soft);font-size:.9rem}
th,td{padding:9px 8px 9px 0;border-top:1px solid var(--line);text-align:left;vertical-align:top}
thead th{border-top:0;color:var(--soft);font-size:.85rem;font-weight:500}
tbody th{font-weight:500}
td span{display:block}
td span{white-space:nowrap}
td small,th small{display:block;color:var(--soft);font-size:.85rem;font-weight:400}
thead th:first-child{width:30%}
.go td{font-weight:600}
.go .more td{border-top:0;padding-top:0}
td b{display:inline-block;min-width:3.1em;font-weight:600}
td i{color:var(--soft);font-style:normal}
.provisional{color:var(--soft)}
.provisional b{font-weight:500}
.months{display:flex;flex-wrap:wrap;gap:0 16px;margin:0 0 8px;padding:0;list-style:none}
.months a{display:inline-flex;align-items:center;min-height:44px}
:target{scroll-margin-top:8px}
`

export function page(p: Page): string {
  const url = `${SITE}${p.path}`
  const crumbs = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Kør til Mandø', item: `${SITE}/` },
      { '@type': 'ListItem', position: 2, name: p.crumb, item: url },
    ],
  }
  return `<!doctype html>
<html lang="da">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
<title>${esc(p.title)}</title>
<meta name="description" content="${esc(p.description)}">
<link rel="canonical" href="${url}">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Kør til Mandø">
<meta property="og:locale" content="da_DK">
<meta property="og:url" content="${url}">
<meta property="og:title" content="${esc(p.title)}">
<meta property="og:description" content="${esc(p.description)}">
<meta property="og:image" content="${SITE}/icon-512.png">
<meta name="twitter:card" content="summary">
<script>try{var t=localStorage.getItem('theme');if(t==='dark'||t==='light')document.documentElement.style.colorScheme=t}catch(e){}</script>
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600;700&display=swap">
<style>${CSS}</style>
<script type="application/ld+json">${JSON.stringify(crumbs).replace(/</g, '\\u003c')}</script>
</head>
<body>
<a class="back" href="/">← Kør til Mandø</a>
<main>
<h1>${esc(p.heading)}</h1>
${p.body}
</main>
${COUNT}
</body>
</html>
`
}

// The visit counter's beacon (src/lib/analytics.ts) without the app around it:
// same endpoint, nothing stored on the device. Counted under the route 'other'.
const COUNT = `<script>if(!navigator.webdriver&&navigator.sendBeacon)navigator.sendBeacon('/api/visit',new Blob([JSON.stringify({p:location.pathname,r:document.referrer||'',l:'da'})],{type:'application/json'}))</script>`

export const dayLabel = (d: { label: string; date?: string }): string =>
  esc(d.label) + (d.date ? ` <small>${esc(d.date)}</small>` : '')

/** One table row per day, with that day's low and high waters. */
export function tideTable(caption: string, days: Array<{ label: string; date?: string; tides: Tide[] }>, time: (ms: number) => string): string {
  const cell = (tides: Tide[]): string =>
    tides
      .map((x) => `<span${x.kind === 'table' ? ' class="provisional"' : ''}><b>${time(x.t)}</b> <i>${signed(x.cm)}</i></span>`)
      .join('') || '–'
  const rows = days
    .map(
      (d) =>
        `<tr><th scope="row">${dayLabel(d)}</th><td>${cell(d.tides.filter((x) => x.high))}</td><td>${cell(d.tides.filter((x) => !x.high))}</td></tr>`,
    )
    .join('\n')
  return `<table>
<caption>${esc(caption)}</caption>
<thead><tr><th scope="col">Dag</th><th scope="col">Højvande</th><th scope="col">Lavvande</th></tr></thead>
<tbody>
${rows}
</tbody>
</table>`
}
