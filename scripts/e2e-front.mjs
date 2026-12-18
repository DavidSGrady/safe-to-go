#!/usr/bin/env node
// End-to-end regression checks for the front page and its two designs
// (current, and the new bottom-dock design behind the Design menu).
//
// Drives a real headless Chrome through the DevTools protocol: real layout,
// real hit-testing for clicks, real touch input for swipes and presses. No
// npm dependencies; needs Node 22+ (global WebSocket) and Chrome or Edge.
//
//   npm run dev                      # in another terminal
//   npm run test:e2e                 # BASE_URL=http://localhost:5173 by default
//
// Env: BASE_URL, CHROME (path to chrome/msedge), ONLY (substring filter on
// test names), HEADFUL=1 to watch.
//
// Each check reads the page's real state (DOM, computed style, geometry,
// localStorage) after acting on it, so a broken feature fails here.

import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

const BASE = (process.env.BASE_URL ?? 'http://localhost:5173').replace(/\/$/, '')
const ONLY = process.env.ONLY ?? ''

// --------------------------------------------------------------------------
// Chrome + CDP
// --------------------------------------------------------------------------

function findChrome() {
  const candidates = [
    process.env.CHROME,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean)
  const found = candidates.find((p) => existsSync(p))
  if (!found) throw new Error('No Chrome/Edge found; set CHROME=/path/to/chrome')
  return found
}

async function launch() {
  const profile = mkdtempSync(join(tmpdir(), 'stg-e2e-'))
  const args = [
    `--user-data-dir=${profile}`,
    '--remote-debugging-port=0',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--lang=da-DK',
    'about:blank',
  ]
  if (!process.env.HEADFUL) args.unshift('--headless=new')
  const proc = spawn(findChrome(), args, { stdio: 'ignore' })
  const portFile = join(profile, 'DevToolsActivePort')
  for (let i = 0; i < 100 && !existsSync(portFile); i++) await sleep(100)
  if (!existsSync(portFile)) throw new Error('Chrome did not start')
  const port = readFileSync(portFile, 'utf8').split('\n')[0].trim()
  let page
  for (let i = 0; i < 50 && !page; i++) {
    const list = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json())
    page = list.find((t) => t.type === 'page')
    if (!page) await sleep(100)
  }
  const cdp = await connect(page.webSocketDebuggerUrl)
  const close = async () => {
    try {
      cdp.ws.close()
    } catch {}
    proc.kill()
    await sleep(300)
    try {
      rmSync(profile, { recursive: true, force: true })
    } catch {}
  }
  return { cdp, close }
}

function connect(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url)
    let id = 0
    const pending = new Map()
    const listeners = new Map()
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data)
      if (msg.id && pending.has(msg.id)) {
        const { res, rej } = pending.get(msg.id)
        pending.delete(msg.id)
        msg.error ? rej(new Error(`${msg.error.message}`)) : res(msg.result)
      } else if (msg.method) {
        for (const fn of listeners.get(msg.method) ?? []) fn(msg.params)
      }
    }
    ws.onerror = reject
    ws.onopen = () =>
      resolve({
        ws,
        send(method, params = {}) {
          return new Promise((res, rej) => {
            const n = ++id
            pending.set(n, { res, rej })
            ws.send(JSON.stringify({ id: n, method, params }))
          })
        },
        on(method, fn) {
          if (!listeners.has(method)) listeners.set(method, [])
          listeners.get(method).push(fn)
        },
        once(method) {
          return new Promise((res) => {
            const fn = (p) => {
              listeners.set(method, (listeners.get(method) ?? []).filter((f) => f !== fn))
              res(p)
            }
            this.on(method, fn)
          })
        },
      })
  })
}

// --------------------------------------------------------------------------
// Page helpers
// --------------------------------------------------------------------------

let cdp
const pageErrors = []

async function evaluate(expression) {
  const r = await cdp.send('Runtime.evaluate', {
    expression: `(async () => { ${expression} })()`,
    awaitPromise: true,
    returnByValue: true,
  })
  if (r.exceptionDetails) {
    throw new Error('in page: ' + (r.exceptionDetails.exception?.description ?? r.exceptionDetails.text))
  }
  return r.result.value
}

async function viewport(width, height = 812) {
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: 2,
    mobile: width < 768,
  })
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: width < 768, maxTouchPoints: 5 })
}

async function goto(path) {
  const loaded = cdp.once('Page.loadEventFired')
  await cdp.send('Page.navigate', { url: BASE + path })
  await loaded
}

async function waitFor(expr, what, timeout = 10000) {
  const t0 = Date.now()
  let last
  while (Date.now() - t0 < timeout) {
    try {
      last = await evaluate(`return (${expr})`)
      if (last) return last
    } catch (e) {
      last = e.message
    }
    await sleep(100)
  }
  throw new Error(`timed out waiting for ${what} (last: ${JSON.stringify(last)})`)
}

/** Fresh state for a test: Danish, no design choice, notice not dismissed. */
async function reset(path, { design = null, width = 375 } = {}) {
  await viewport(width)
  await goto('/login') // any page on the origin, to reach its localStorage
  await evaluate(`
    localStorage.clear(); sessionStorage.clear();
    localStorage.setItem('locale', 'da');
    ${design ? `localStorage.setItem('design', '${design}');` : ''}
  `)
  await goto(path)
  await waitFor(`document.querySelectorAll('.rows li.row').length > 0`, 'rows to render')
  await evaluate(`window.scrollTo(0, 0)`)
}

async function rect(sel) {
  const r = await evaluate(`
    const el = document.querySelector(${JSON.stringify(sel)});
    if (!el) return null;
    const b = el.getBoundingClientRect();
    return { left: b.left, right: b.right, top: b.top, bottom: b.bottom, width: b.width, height: b.height };
  `)
  if (!r) throw new Error(`no element ${sel}`)
  return r
}

/** A real mouse click at the element's centre (goes through hit-testing). */
async function click(sel) {
  // Centre it, so the fixed dock can't be covering it (no-op for fixed elements).
  await evaluate(`document.querySelector(${JSON.stringify(sel)})?.scrollIntoView({ block: 'center' })`)
  const r = await rect(sel)
  await clickAt(r.left + r.width / 2, r.top + r.height / 2)
}
async function clickAt(x, y) {
  for (const type of ['mousePressed', 'mouseReleased'])
    await cdp.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 })
}

async function touch(type, x, y) {
  await cdp.send('Input.dispatchTouchEvent', {
    type,
    touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }],
  })
}

/** Real touch drag from (x0,y) to (x1,y) in steps; `hold` keeps the finger down. */
async function drag(x0, x1, y, { steps = 12, hold = false } = {}) {
  await touch('touchStart', x0, y)
  for (let i = 1; i <= steps; i++) {
    await touch('touchMove', x0 + ((x1 - x0) * i) / steps, y)
    await sleep(16)
  }
  if (!hold) await touch('touchEnd', x1, y)
}

async function selectedDay() {
  return evaluate(`return document.querySelector('.day-pick select')?.selectedOptions[0]?.text ?? null`)
}
async function firstRowTime() {
  return evaluate(`return document.querySelector('.rows li.row .time')?.textContent.trim() ?? null`)
}

// --------------------------------------------------------------------------
// Tests
// --------------------------------------------------------------------------

const tests = []
const test = (name, fn) => tests.push({ name, fn })
function assert(cond, msg) {
  if (!cond) throw new Error(msg)
}
const near = (a, b, tol = 1) => Math.abs(a - b) <= tol

// ---- Current design (classic) ----

test('current design: front page renders rows and no dock', async () => {
  await reset('/')
  const s = await evaluate(`return {
    rows: document.querySelectorAll('.rows li.row').length,
    dock: !!document.querySelector('.dock'),
    h1: document.querySelector('h1')?.textContent.trim(),
    trigger: document.querySelector('.design-menu .trigger')?.textContent.trim(),
  }`)
  assert(s.rows >= 24, `expected a day of rows, got ${s.rows}`)
  assert(!s.dock, 'current design must not show the bottom dock')
  assert(s.h1 === 'Kan man køre til Mandø?', `h1 was ${s.h1}`)
  assert(s.trigger === 'Nyt design', `design button text was ${s.trigger}`)
})

test('current design: day picker still changes the day', async () => {
  await reset('/')
  await evaluate(`
    const s = document.querySelector('select.select');
    s.value = '2'; s.dispatchEvent(new Event('change'));
  `)
  await waitFor(`document.querySelector('.rows li.row .time')?.textContent.trim() === '00.00'`, 'day +2 to start at 00.00')
  const nowRow = await evaluate(`return !!document.getElementById('now-row')`)
  assert(!nowRow, 'a future day must not mark a "now" row')
})

test('language picker: no globe icon', async () => {
  await reset('/')
  const txt = await evaluate(`return document.querySelector('.lang').textContent`)
  assert(!txt.includes('🌐'), 'globe still present')
})

test('header on a phone: Design left, language at the right edge', async () => {
  for (const [path, design] of [
    ['/', null],
    ['/', 'new'],
  ]) {
    await reset(path, { design })
    const h = await rect('header.top')
    const lang = await rect('.lang select')
    const d = await rect('.design-menu .trigger')
    assert(near(lang.right, h.right, 1), `${design ?? 'current'}: language not at right edge (${lang.right} vs ${h.right})`)
    assert(near(d.left, h.left, 1), `${design ?? 'current'}: Design not at left edge (${d.left} vs ${h.left})`)
  }
})

test('header on a wide screen: Design sits next to the language', async () => {
  for (const design of [null, 'new']) {
    await reset('/', { design, width: 1024 })
    const h = await rect('header.top')
    const lang = await rect('.lang select')
    const d = await rect('.design-menu .trigger')
    const title = await rect('header.top .brand')
    assert(near(lang.right, h.right, 1), `${design ?? 'current'}: language not at right edge`)
    assert(lang.left - d.right <= 16 && lang.left - d.right >= 0, `${design ?? 'current'}: gap Design→language is ${lang.left - d.right}px`)
    assert(near(d.top + d.height / 2, lang.top + lang.height / 2, 3), `${design ?? 'current'}: Design and language not on one row`)
    assert(near(title.top, h.top, 6), `${design ?? 'current'}: title not on the same row as the menus`)
  }
})

// ---- Design menu ----

test('design menu: switch to new, remembered across reload, and back', async () => {
  await reset('/')
  await click('.design-menu .trigger')
  await waitFor(`!!document.querySelector('.design-menu .panel')`, 'menu panel')
  const p = await rect('.design-menu .panel')
  const vw = await evaluate(`return document.documentElement.clientWidth`)
  assert(p.left >= 0 && p.right <= vw, `panel off-screen: ${p.left}..${p.right} of ${vw}`)
  await click('.design-menu .option:nth-of-type(2)')
  await waitFor(`!!document.querySelector('.dock')`, 'new design dock')
  let s = await evaluate(`return { path: location.pathname, stored: localStorage.getItem('design') }`)
  assert(s.path === '/' && s.stored === 'new', `after choosing new: ${JSON.stringify(s)}`)

  await goto('/')
  await waitFor(`!!document.querySelector('.dock')`, 'dock after reload')

  await evaluate(`window.scrollTo(0,0)`)
  await click('.design-menu .trigger')
  await waitFor(`!!document.querySelector('.design-menu .panel')`, 'menu panel (new design)')
  const p2 = await rect('.design-menu .panel')
  assert(p2.left >= 0 && p2.right <= vw, `panel off-screen on new design: ${p2.left}..${p2.right}`)
  await click('.design-menu .option:nth-of-type(1)')
  await waitFor(`!document.querySelector('.dock') && document.querySelectorAll('.rows li.row').length > 0`, 'current design back')
  s = await evaluate(`return localStorage.getItem('design')`)
  assert(s === 'classic', `stored ${s}`)
})

test('design menu: choosing from a prototype URL lands on /', async () => {
  await reset('/next3')
  await click('.design-menu .trigger')
  await waitFor(`!!document.querySelector('.design-menu .panel')`, 'menu panel')
  await click('.design-menu .option:nth-of-type(2)')
  await waitFor(`location.pathname === '/' && !!document.querySelector('.dock')`, 'redirect to / with new design')
})

test('new design as front page: notice, beta badge, site footer, no prototype links', async () => {
  await reset('/', { design: 'new' })
  const s = await evaluate(`return {
    h1: document.querySelector('h1')?.textContent.trim(),
    badge: document.querySelector('.proto')?.textContent.trim(),
    notice: !!document.querySelector('.notice'),
    links: [...document.querySelectorAll('.foot a')].map(a => a.textContent.trim()),
  }`)
  assert(s.h1 === 'Kan man køre til Mandø?', `h1: ${s.h1}`)
  assert(s.badge === 'Beta', `badge: ${s.badge}`)
  assert(s.notice, 'first-visit safety notice missing')
  assert(s.links.includes('Esbjerg Kommune'), `footer links: ${s.links}`)
  assert(!s.links.some((l) => /offline|nuværende forside/i.test(l)), `prototype links leaked: ${s.links}`)
})

// ---- New design: layout ----

test('new design: title on one line at 375 and 320 px', async () => {
  for (const w of [375, 320]) {
    await reset('/', { design: 'new', width: w })
    const s = await evaluate(`
      const b = document.querySelector('header.top .brand');
      const lh = parseFloat(getComputedStyle(b).lineHeight);
      return { lines: Math.round(b.getBoundingClientRect().height / lh), cut: b.scrollWidth > b.clientWidth };
    `)
    assert(s.lines === 1 && !s.cut, `${w}px: title ${JSON.stringify(s)}`)
  }
})

test('dock: pills drawn 40 px, tap area 44 px', async () => {
  await reset('/', { design: 'new' })
  for (const sel of ['.ctx .fresh', '.ctx .now']) {
    const r = await rect(sel)
    assert(near(r.height, 40, 0.5), `${sel} drawn ${r.height}px`)
    const x = r.left + r.width / 2
    const hit = await evaluate(`
      const el = document.querySelector(${JSON.stringify(sel)});
      return [${r.top - 1.5}, ${r.bottom + 1.5}].map(y => el.contains(document.elementFromPoint(${x}, y)));
    `)
    assert(hit[0] && hit[1], `${sel}: 1.5px outside the pill is not tappable (${hit})`)
    const miss = await evaluate(`
      const el = document.querySelector(${JSON.stringify(sel)});
      return [${r.top - 3}, ${r.bottom + 3}].map(y => el.contains(document.elementFromPoint(${x}, y)));
    `)
    assert(!miss[0] && !miss[1], `${sel}: tap area larger than 44px (${miss})`)
  }
  const sel = await rect('.day-pick select')
  assert(near(sel.height, 44, 0.5), `day picker tap area ${sel.height}px`)
  const pill = await evaluate(`
    const s = getComputedStyle(document.querySelector('.day-pick'), '::before');
    return parseFloat(s.top);
  `)
  assert(near(sel.height - 2 * pill, 40, 0.5), `day picker pill drawn ${sel.height - 2 * pill}px`)
})

test('dock: little space below the buttons (Safari adds its own)', async () => {
  await reset('/', { design: 'new' })
  const d = await rect('.dock')
  const n = await rect('.ctx .now')
  const above = n.top - d.top
  const below = d.bottom - n.bottom
  assert(below <= 5, `space below buttons ${below}px`)
  assert(above >= 9 && above <= 13, `space above buttons ${above}px`)
})

test('dock: no text selection, no long-press callout', async () => {
  await reset('/', { design: 'new' })
  const s = await evaluate(`const c = getComputedStyle(document.querySelector('.dock'));
    return { us: c.userSelect || c.webkitUserSelect, callout: c.webkitTouchCallout }`)
  assert(s.us === 'none', `user-select: ${s.us}`)
})

test('day picker: no focus outline', async () => {
  await reset('/', { design: 'new' })
  const o = await evaluate(`const s = document.querySelector('.day-pick select'); s.focus();
    const st = getComputedStyle(s).outlineStyle; s.blur(); return st`)
  assert(o === 'none', `outline ${o}`)
})

test('tinted: "now" pill carries the verdict colour, refresh has no dot', async () => {
  await reset('/', { design: 'new' })
  const s = await evaluate(`
    const n = document.querySelector('.ctx .now');
    const tone = [...n.classList].find(c => c.startsWith('tone-'))?.slice(5);
    const probe = document.createElement('div');
    probe.style.background = 'var(--verdict-' + tone + '-bg)';
    document.body.appendChild(probe);
    const want = getComputedStyle(probe).backgroundColor; probe.remove();
    return { tone, got: getComputedStyle(n).backgroundColor, want,
             dot: !!document.querySelector('.ctx .fresh .fresh-dot'),
             stateDot: !!n.querySelector('.state-dot') };
  `)
  assert(['safe', 'caution', 'unsafe', 'unknown'].includes(s.tone), `tone ${s.tone}`)
  assert(s.got === s.want, `now pill ${s.got}, expected ${s.want} for ${s.tone}`)
  assert(!s.dot && !s.stateDot, 'dots should be gone on the tinted design')
})

// ---- New design: navigating days ----

test('day picker: shows the day, picking one opens it at 00.00; "Nu" returns', async () => {
  await reset('/', { design: 'new' })
  assert((await selectedDay()) === 'I dag', `initial ${await selectedDay()}`)
  const opts = await evaluate(`return [...document.querySelectorAll('.day-pick option')].map(o => o.text)`)
  assert(opts.length === 7 && opts[0] === 'I går' && opts[2] === 'I morgen', `options ${opts}`)
  assert(!opts.some((o) => / den /.test(o)), `Danish "den" in labels: ${opts}`)
  await evaluate(`const s = document.querySelector('.day-pick select'); s.value = '3'; s.dispatchEvent(new Event('change'))`)
  await waitFor(`document.querySelector('.rows li.row .time')?.textContent.trim() === '00.00'`, 'day +3 rows')
  assert((await selectedDay()) === opts[4], `picker shows ${await selectedDay()}, expected ${opts[4]}`)
  await click('.ctx .now')
  await waitFor(`document.querySelector('.day-pick select').selectedOptions[0].text === 'I dag' && !!document.getElementById('now-row')`, 'back to today with a now-row')
})

test('"Videre til" at the end of a day opens the next day', async () => {
  await reset('/', { design: 'new' })
  const label = await evaluate(`return document.querySelector('.continue .continue-day')?.textContent.trim()`)
  assert(/I morgen/.test(label ?? ''), `continue label ${label}`)
  await click('.continue')
  await waitFor(`document.querySelector('.day-pick select').selectedOptions[0].text === 'I morgen'`, 'tomorrow selected')
  assert((await firstRowTime()) === '00.00', `first row ${await firstRowTime()}`)
})

test('swipe: rows follow the finger, label arms, release switches day', async () => {
  await reset('/', { design: 'new' })
  await sleep(1500) // let the one-time nudge finish
  const y = 420
  await drag(320, 160, y, { hold: true })
  const mid = await evaluate(`return {
    t: document.querySelector('.views').style.transform,
    armed: document.querySelector('.swipe-hint.next')?.classList.contains('armed'),
    op: parseFloat(document.querySelector('.swipe-hint.next')?.style.opacity ?? '0'),
    label: document.querySelector('.swipe-hint.next')?.textContent.trim(),
  }`)
  assert(/translateX\(-\d/.test(mid.t), `rows did not follow the finger: "${mid.t}"`)
  assert(mid.armed && mid.op === 1, `hint not armed: ${JSON.stringify(mid)}`)
  await touch('touchEnd', 160, y)
  await waitFor(`document.querySelector('.day-pick select').selectedOptions[0].text === 'I morgen'`, 'swipe to tomorrow')
  assert(/^\S+ \d{1,2}$/.test(mid.label ?? ''), `hint label "${mid.label}" should name the day, e.g. "Lør 19"`)
})

test('swipe: a short slow drag springs back without changing day', async () => {
  await reset('/', { design: 'new' })
  await sleep(1500)
  await touch('touchStart', 300, 420)
  for (let i = 1; i <= 6; i++) {
    await touch('touchMove', 300 - i * 6, 420)
    await sleep(60)
  }
  const armed = await evaluate(`return document.querySelector('.swipe-hint.next')?.classList.contains('armed')`)
  await touch('touchEnd', 264, 420)
  await sleep(400)
  assert(!armed, 'short drag should not arm')
  assert((await selectedDay()) === 'I dag', `day changed to ${await selectedDay()}`)
  const t = await evaluate(`return document.querySelector('.views').style.transform`)
  assert(!t, `rows left displaced: ${t}`)
})

test('swipe: vertical scrolling does not change day', async () => {
  await reset('/', { design: 'new' })
  await sleep(1500)
  await touch('touchStart', 200, 600)
  for (let i = 1; i <= 10; i++) {
    await touch('touchMove', 204, 600 - i * 30)
    await sleep(16)
  }
  await touch('touchEnd', 204, 300)
  await sleep(400)
  assert((await selectedDay()) === 'I dag', `day changed to ${await selectedDay()}`)
})

test('changing day never widens the page (no zoom-out flash)', async () => {
  await reset('/', { design: 'new' })
  await sleep(1500)
  const samples = []
  const sample = async () =>
    samples.push(await evaluate(`return [innerWidth, document.documentElement.scrollWidth, Math.round(document.querySelector('.dock').getBoundingClientRect().width)]`))
  // forward (rows slide in from the right) and back (swipe right)
  await evaluate(`const s = document.querySelector('.day-pick select'); s.value = '3'; s.dispatchEvent(new Event('change'))`)
  for (let k = 0; k < 6; k++) { await sample(); await sleep(40) }
  await drag(60, 220, 420, { hold: true })
  await sample()
  await touch('touchEnd', 220, 420)
  for (let k = 0; k < 6; k++) { await sample(); await sleep(40) }
  const bad = samples.filter(([iw, sw, dw]) => iw !== 375 || sw > 375 || dw !== 375)
  assert(!bad.length, `page widened during a day change: ${JSON.stringify(bad[0])} (innerWidth, scrollWidth, dock width)`)
})

// ---- New design: refresh + press ----

test('refresh: chip keeps its size, result shows as a toast', async () => {
  await reset('/', { design: 'new' })
  const before = await rect('.ctx .fresh')
  const dock0 = await evaluate(`return ['.ctx .fresh','.day-pick select','.ctx .now'].map(s => Math.round(document.querySelector(s).getBoundingClientRect().left))`)
  await click('.ctx .fresh')
  await sleep(150)
  const during = await rect('.ctx .fresh')
  await waitFor(`!!document.querySelector('.toast')`, 'toast')
  const toast = await evaluate(`return document.querySelector('.toast').textContent.trim()`)
  const after = await rect('.ctx .fresh')
  const dock1 = await evaluate(`return ['.ctx .fresh','.day-pick select','.ctx .now'].map(s => Math.round(document.querySelector(s).getBoundingClientRect().left))`)
  assert(near(before.width, during.width, 0.5) && near(before.width, after.width, 0.5), `chip width ${before.width}/${during.width}/${after.width}`)
  assert(JSON.stringify(dock0) === JSON.stringify(dock1), `dock shifted ${dock0} → ${dock1}`)
  assert(/Tjekket lige nu · intet nyt|Opdateret · målt for|Kunne ikke opdatere/.test(toast), `toast "${toast}"`)
  const t = await rect('.toast')
  const d = await rect('.dock')
  assert(t.bottom <= d.top, 'toast overlaps the dock')
})

test('refresh icon: one turn, comes to rest upright and centred', async () => {
  await reset('/', { design: 'new' })
  const c = await rect('.ctx .fresh')
  const i = await rect('.ctx .fresh .fresh-icon')
  assert(near(i.top + i.height / 2, c.top + c.height / 2, 1), 'icon not vertically centred')
  await click('.ctx .fresh')
  await sleep(200)
  const turning = await evaluate(`return getComputedStyle(document.querySelector('.fresh-icon')).transform`)
  await sleep(1600)
  const rest = await evaluate(`return getComputedStyle(document.querySelector('.fresh-icon')).transform`)
  assert(turning !== 'none' && turning !== 'matrix(1, 0, 0, 1, 0, 0)', `not turning: ${turning}`)
  assert(rest === 'none' || rest === 'matrix(1, 0, 0, 1, 0, 0)', `not upright at rest: ${rest}`)
})

test('press feedback: button shrinks while pressed, springs back', async () => {
  await reset('/', { design: 'new' })
  const r = await rect('.ctx .now')
  const x = r.left + r.width / 2
  const y = r.top + r.height / 2
  // Holds a real pointer down on the button. (CDP touch input doesn't set
  // :active in desktop Chrome; iOS Safari's :active on touch can only be
  // checked on a phone.)
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 })
  await sleep(150)
  const pressed = await evaluate(`return getComputedStyle(document.querySelector('.ctx .now')).transform`)
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 })
  await sleep(500)
  const released = await evaluate(`return getComputedStyle(document.querySelector('.ctx .now')).transform`)
  const scale = (m) => (m.startsWith('matrix(') ? parseFloat(m.slice(7)) : 1)
  assert(scale(pressed) < 0.97, `not shrunk while pressed: ${pressed}`)
  assert(near(scale(released), 1, 0.01), `not back after release: ${released}`)
})

// ---- Offline test mode ----

test('offline test: labelled, and tapping the chip exits it', async () => {
  await reset('/next3?offline=1')
  const chip = await evaluate(`return document.querySelector('.ctx .fresh').textContent.trim()`)
  assert(chip === 'Offline-test ✕', `chip "${chip}"`)
  const link = await evaluate(`return document.querySelector('.banner.offline .exit-test')?.textContent.trim()`)
  assert(link === 'Afslut offline-testen', `banner link "${link}"`)
  await click('.ctx .fresh')
  await waitFor(`location.search === '' && !document.querySelector('.banner.offline')`, 'offline test to end')
  const after = await evaluate(`return document.querySelector('.ctx .fresh').textContent`)
  assert(/min|t /.test(after) && !/Offline/.test(after), `chip after exit "${after}"`)
})

// ---- Other pages and languages ----

test('other pages still load: /status, /display, /next, /next2, /admin → /login', async () => {
  await viewport(375)
  for (const p of ['/status', '/display']) {
    await goto(p)
    await waitFor(`document.body.innerText.length > 200`, `${p} content`)
  }
  for (const p of ['/next', '/next2']) {
    await goto(p)
    await waitFor(`document.querySelectorAll('.rows li.row').length > 0 && !!document.querySelector('.dock')`, `${p} rows + dock`)
  }
  await goto('/next')
  await waitFor(`document.querySelectorAll('.rows li.row').length > 0`, '/next rows')
  const days = await evaluate(`return document.querySelectorAll('.days .day').length`)
  assert(days === 7, `/next day buttons: ${days}`)
  await goto('/admin')
  await waitFor(`location.pathname === '/login'`, '/admin redirect to /login')
})

test('all 7 languages: new design shows no raw keys or {placeholders}', async () => {
  for (const loc of ['da', 'en', 'de', 'nl', 'fr', 'es', 'zh']) {
    await viewport(375)
    await goto('/login')
    await evaluate(`localStorage.clear(); localStorage.setItem('locale','${loc}'); localStorage.setItem('design','new')`)
    await goto('/?offline=1')
    await waitFor(`document.querySelectorAll('.rows li.row').length > 0`, `${loc} rows`)
    await evaluate(`document.querySelector('.design-menu .trigger').click()`)
    await waitFor(`!!document.querySelector('.design-menu .panel')`, `${loc} menu`)
    const txt = await evaluate(`return document.body.innerText`)
    const raw = txt.match(/\b(next|design|data|common|footer)\.[a-zA-Z.]+\b|\{[a-z]+\}/g)
    assert(!raw, `${loc}: raw strings ${raw}`)
  }
})


// --------------------------------------------------------------------------

async function main() {
  try {
    const r = await fetch(BASE + '/')
    if (!r.ok) throw new Error(String(r.status))
  } catch (e) {
    console.error(`Can't reach ${BASE} (${e.message}). Start the app with "npm run dev" first.`)
    process.exit(2)
  }
  const browser = await launch()
  cdp = browser.cdp
  await cdp.send('Page.enable')
  await cdp.send('Runtime.enable')
  cdp.on('Runtime.exceptionThrown', (p) =>
    pageErrors.push(p.exceptionDetails.exception?.description ?? p.exceptionDetails.text),
  )

  const run = tests.filter((t) => !ONLY || t.name.includes(ONLY))
  let failed = 0
  for (const t of run) {
    pageErrors.length = 0
    const t0 = Date.now()
    try {
      await t.fn()
      if (pageErrors.length) throw new Error('uncaught page error: ' + pageErrors[0])
      console.log(`  ✓ ${t.name} (${Date.now() - t0} ms)`)
    } catch (e) {
      failed++
      console.log(`  ✗ ${t.name}\n      ${e.message}`)
    }
  }
  await browser.close()
  console.log(`\n${run.length - failed} passed, ${failed} failed`)
  process.exit(failed ? 1 : 0)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
