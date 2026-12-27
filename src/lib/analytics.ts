// First-party, cookieless page counting. Fired from router.afterEach; the
// server side is api/visit.ts and the visit_record RPC (see the migration
// 20260919000000_visitor_counts.sql, whose header explains the whole design).
//
// THIS MODULE STORES NOTHING ON THE DEVICE, AND MUST NOT START.
// No cookie, no localStorage, no sessionStorage, no IndexedDB. Consent under
// the Danish cookie order attaches to storing or reading information on the
// visitor's device, not to counting -- so storing nothing is precisely what
// keeps this site free of a consent banner. The module-level `lastPath` /
// `lastAt` below are in-memory only and die with the tab, which is fine; the
// moment any of this is persisted, the site needs a consent banner.
//
// Nothing here renders. There is no visitor-facing counter anywhere on the
// site, by design -- the numbers are read from the Supabase SQL editor using
// supabase/visitor_queries.sql.

import { hasSupabase } from './supabase'
import type { Use } from './uses'

/**
 * Routes worth counting. Must stay in step with COUNTED_ROUTES in api/visit.ts
 * and the _route clamp in visit_record. /admin and /login are not visitors, and
 * /display is the shop kiosk, which reloads itself every 12 hours.
 */
const COUNTED = new Set(['/', '/status'])

/**
 * Ignore a repeat of the same path within this window. Guards against a
 * double-fired navigation or a visitor leaning on reload; the DB has its own,
 * much higher per-visitor cap as a backstop.
 */
const REPEAT_GUARD_MS = 30_000

let lastPath = ''
let lastAt = 0

/** Whether to count at all. Dev and demo traffic must never reach prod counts. */
function enabled(): boolean {
  return (
    // `vite dev` does not serve api/*, and a `vite preview` of a production
    // build would otherwise write to the real counters.
    import.meta.env.PROD &&
    hasSupabase &&
    typeof navigator !== 'undefined' &&
    // Cheap automation filter; the real bot filtering is server-side.
    navigator.webdriver !== true
  )
}

/**
 * Record one pageview. Never throws, never blocks navigation, and never
 * reports failure -- a lost count is always preferable to a degraded page.
 *
 * `poster` is the tag from a printed QR code (`/?fra=cafe-plakat`). It names a
 * place, never a person, and is counted in the referrer totals as `qr-<tag>`.
 */
export function recordPageview(path: string, locale: string, poster = ''): void {
  if (!enabled() || !COUNTED.has(path)) return

  // A speculation-rules prerender should only count if the visitor actually
  // arrives, so defer until activation.
  const doc = document as Document & { prerendering?: boolean }
  if (doc.prerendering) {
    doc.addEventListener('prerenderingchange', () => recordPageview(path, locale, poster), {
      once: true,
    })
    return
  }

  const now = Date.now()
  if (path === lastPath && now - lastAt < REPEAT_GUARD_MS) return
  lastPath = path
  lastAt = now

  const payload = JSON.stringify({ p: path, r: document.referrer || '', l: locale, q: poster })

  // Idle, so counting never competes with first paint.
  if ('requestIdleCallback' in window) {
    requestIdleCallback(() => send(payload), { timeout: 2000 })
  } else {
    setTimeout(() => send(payload), 0)
  }
}

/** Counted already since the page was loaded. In memory only, like `lastPath`. */
const used = new Set<Use>()

/**
 * Count that something on the front page was used, at most once per page load,
 * so the number reads as "in how many visits". Call it from what the visitor
 * does, never from what the page does by itself or restores from storage:
 * reporting a stored setting would be reading the device, which needs consent.
 */
export function recordUse(name: Use | null): void {
  if (!name || used.has(name) || !enabled() || window.location.pathname !== '/') return
  used.add(name)
  send(JSON.stringify({ u: name }))
}

function send(payload: string): void {
  try {
    // sendBeacon is the right primary: the browser queues it, it survives
    // unload, it cannot be cancelled by a route change, and it never delays
    // navigation. It returns false when the queue is full -- which is exactly
    // when the keepalive fetch should take over. Same-origin, so the JSON
    // Blob still costs no CORS preflight.
    const blob = new Blob([payload], { type: 'application/json' })
    if (navigator.sendBeacon?.('/api/visit', blob)) return
  } catch {
    // fall through to fetch
  }
  void fetch('/api/visit', {
    method: 'POST',
    keepalive: true,
    body: payload,
    headers: { 'Content-Type': 'application/json' },
  }).catch(() => {})
}
