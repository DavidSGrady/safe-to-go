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
const i18nWarnings = []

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

/** Fresh state for a test: no design choice, notice not dismissed. */
async function reset(path, { design = null, width = 375, locale = 'da', rows = true } = {}) {
  await viewport(width)
  await goto('/login') // any page on the origin, to reach its storage
  await evaluate(`
    localStorage.clear(); sessionStorage.clear();
    localStorage.setItem('locale', '${locale}');
    ${design ? `localStorage.setItem('design', '${design}');` : ''}
  `)
  await goto(path)
  if (!rows) return
  await waitFor(`document.querySelectorAll('.rows li.row').length > 0`, 'rows to render')
  // Guard: the design the test asked for is the one showing.
  if (path.split('?')[0] === '/') {
    const dock = await evaluate(`return !!document.querySelector('.dock')`)
    assert(dock === (design === 'new'), `expected the ${design === 'new' ? 'new' : 'current'} design at /, dock=${dock}`)
  }
  await evaluate(`window.scrollTo(0, 0)`)
}

/** Wait for the new design's one-time swipe nudge to play out (or not start). */
async function waitNudge() {
  let seen = false
  const t0 = Date.now()
  while (Date.now() - t0 < 3000) {
    const t = await evaluate(`return document.querySelector('.views')?.style.transform ?? ''`)
    if (t) seen = true
    else if (seen) return
    await sleep(50)
  }
}

async function key(k) {
  for (const type of ['keyDown', 'keyUp'])
    await cdp.send('Input.dispatchKeyEvent', { type, key: k, code: k, windowsVirtualKeyCode: k === 'Escape' ? 27 : 0 })
}

async function pickDay(offset) {
  await evaluate(`const s = document.querySelector('.day-pick select'); s.value = '${offset}'; s.dispatchEvent(new Event('change'))`)
  await waitFor(`document.querySelector('.day-pick select').value === '${offset}'`, `day ${offset}`)
  await sleep(250)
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
    trigger: document.querySelector('.design-menu .burger')?.getAttribute('aria-label'),
  }`)
  assert(s.rows >= 24, `expected a day of rows, got ${s.rows}`)
  assert(!s.dock, 'current design must not show the bottom dock')
  assert(s.h1 === 'Kan man køre til Mandø?', `h1 was ${s.h1}`)
  assert(s.trigger === 'Menu', `menu button is called ${s.trigger}`)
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

test('menu button: same spot on all four pages, scrolled or not, and over nothing', async () => {
  for (const width of [320, 375, 500, 800, 1280]) {
    const spots = new Set()
    for (const design of [null, 'new', 'short', 'calendar']) {
      await reset('/', { design, width, rows: design === null || design === 'new' })
      await waitFor(`!!document.querySelector('.design-menu .burger') && !!document.querySelector('.beside-menu > *')`, 'menu button')
      for (const y of [0, 500]) {
        await evaluate(`window.scrollTo(0, ${y})`)
        const b = await rect('.design-menu .burger')
        spots.add(`${b.left},${b.top}`)
        assert(b.width >= 44 && b.height >= 44, `button ${b.width}x${b.height}`)
        const r = await rect('.beside-menu > *')
        assert(r.bottom <= b.top || r.left >= b.right, `${design ?? 'standard'} ${width}px, y ${y}: the row runs under the button`)
      }
    }
    assert(spots.size === 1, `${width}px: button at ${[...spots].join(' and ')}`)
  }
})

test('menu: dark, light and system colours, remembered; language', async () => {
  const page = () => evaluate(`return getComputedStyle(document.body).backgroundColor`)
  await reset('/')
  const system = await page()
  await click('.design-menu .burger')
  await waitFor(`!!document.querySelector('.design-menu .panel')`, 'menu panel')
  await click('.themes button:nth-child(3)')
  assert((await page()) === 'rgb(16, 21, 19)', `dark page is ${await page()}`)
  await goto('/')
  await waitFor(`document.querySelectorAll('.rows li.row').length > 0`, 'rows after reload')
  assert((await page()) === 'rgb(16, 21, 19)', `after reload: ${await page()}`)
  await click('.design-menu .burger')
  await waitFor(`!!document.querySelector('.design-menu .panel .lang select')`, 'menu with language')
  await click('.themes button:nth-child(2)')
  assert((await page()) === 'rgb(247, 248, 246)', `light page is ${await page()}`)
  await click('.themes button:nth-child(1)')
  assert((await page()) === system, `system page is ${await page()}, was ${system}`)
  assert((await evaluate(`return localStorage.getItem('theme')`)) === null, 'system leaves a stored theme')
})

// ---- Design menu ----

test('design menu: short answer and calendar open at /, are remembered, and lead back', async () => {
  for (const [n, value, cls] of [[3, 'short', '.v5'], [4, 'calendar', '.v6']]) {
    await reset('/')
    await click('.design-menu .burger')
    await waitFor(`!!document.querySelector('.design-menu .panel')`, 'menu panel')
    await click(`.design-menu .option:nth-of-type(${n})`)
    await waitFor(`!!document.querySelector('${cls}')`, `${value} page`)
    await evaluate(`location.reload()`).catch(() => {})
    await waitFor(`!!document.querySelector('${cls}') && !!document.querySelector('.design-menu .burger')`, `${value} page after reload`)
    const s = await evaluate(`return { path: location.pathname, stored: localStorage.getItem('design') }`)
    assert(s.path === '/' && s.stored === value, `path ${s.path}, stored ${s.stored}`)
    await click('.design-menu .burger')
    await waitFor(`!!document.querySelector('.design-menu .panel')`, 'menu panel')
    const on = await evaluate(`return [...document.querySelectorAll('.design-menu .option')].findIndex((o) => o.classList.contains('on')) + 1`)
    assert(on === n, `menu marks option ${on}, expected ${n}`)
    await click('.design-menu .option:nth-of-type(1)')
    await waitFor(`!!document.querySelector('.page .rows')`, 'standard page')
  }
})

test('design menu: switch to new, remembered across reload, and back', async () => {
  await reset('/')
  await click('.design-menu .burger')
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
  await click('.design-menu .burger')
  await waitFor(`!!document.querySelector('.design-menu .panel')`, 'menu panel (new design)')
  const p2 = await rect('.design-menu .panel')
  assert(p2.left >= 0 && p2.right <= vw, `panel off-screen on new design: ${p2.left}..${p2.right}`)
  await click('.design-menu .option:nth-of-type(1)')
  await waitFor(`!document.querySelector('.dock') && document.querySelectorAll('.rows li.row').length > 0`, 'current design back')
  s = await evaluate(`return localStorage.getItem('design')`)
  assert(s === 'classic', `stored ${s}`)
})

test('design menu: closes on a tap outside and on Escape', async () => {
  await reset('/')
  await click('.design-menu .burger')
  await waitFor(`!!document.querySelector('.design-menu .panel')`, 'menu open')
  await clickAt(200, 700)
  await waitFor(`!document.querySelector('.design-menu .panel')`, 'menu closed by outside tap', 2000)
  await click('.design-menu .burger')
  await waitFor(`!!document.querySelector('.design-menu .panel')`, 'menu open again')
  await key('Escape')
  await waitFor(`!document.querySelector('.design-menu .panel')`, 'menu closed by Escape', 2000)
})

test('design menu: choosing from a prototype URL lands on /', async () => {
  await reset('/next3')
  await click('.design-menu .burger')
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

test('new design as front page: ?offline=1 does nothing', async () => {
  await reset('/?offline=1', { design: 'new' })
  const s = await evaluate(`return { banner: !!document.querySelector('.banner.offline'), chip: document.querySelector('.ctx .fresh').textContent }`)
  assert(!s.banner && !/Offline/.test(s.chip), `offline test leaked onto the front page: ${JSON.stringify(s)}`)
})

// ---- Station and day: per design and shared between them ----

const MANDO = '9007101'
const RIBE = '9006701'

test('current design: station toggle switches the data and is kept per tab', async () => {
  await reset('/')
  const before = await evaluate(`return [...document.querySelectorAll('.rows li.row .val')].slice(0, 40).map(v => v.textContent.trim()).join(',')`)
  await click('.controls .seg-btn:nth-of-type(2)')
  await waitFor(`document.querySelector('.controls .seg-btn.active')?.textContent.trim() === 'Mandø'`, 'Mandø active')
  await waitFor(`[...document.querySelectorAll('.rows li.row .val')].slice(0, 40).map(v => v.textContent.trim()).join(',') !== ${JSON.stringify(before)}`, 'rows to change with the station')
  const s = await evaluate(`return { key: sessionStorage.getItem('dataPage.station'), intro: document.querySelector('.intro').textContent, site: localStorage.getItem('stations') }`)
  assert(s.key === MANDO, `sessionStorage station ${s.key}`)
  assert(/Mandø/.test(s.intro), `intro not updated: ${s.intro}`)
  assert(s.site === null, `site-wide station choice changed: ${s.site}`)
})

test('current design: "Hop til nu" returns to today and the now-row', async () => {
  await reset('/')
  await evaluate(`const s = document.querySelector('select.select'); s.value = '2'; s.dispatchEvent(new Event('change'))`)
  await waitFor(`!document.getElementById('now-row')`, 'day +2')
  await click('.now-strip')
  await waitFor(`document.querySelector('select.select').value === '0' && !!document.getElementById('now-row')`, 'today with now-row')
  await sleep(800)
  const r = await rect('#now-row')
  assert(r.top > 0 && r.bottom < 812, `now-row not in view (${r.top}..${r.bottom})`)
})

test('current design: day, station and scroll survive a reload', async () => {
  await reset('/')
  await click('.controls .seg-btn:nth-of-type(2)')
  await evaluate(`const s = document.querySelector('select.select'); s.value = '2'; s.dispatchEvent(new Event('change'))`)
  await waitFor(`document.querySelector('.rows li.row .time')?.textContent.trim() === '00.00'`, 'day +2')
  await evaluate(`window.scrollTo(0, 900)`)
  await sleep(300)
  await goto('/')
  await waitFor(`document.querySelectorAll('.rows li.row').length > 0`, 'rows after reload')
  await sleep(500)
  const s = await evaluate(`return { day: document.querySelector('select.select').value, st: document.querySelector('.controls .seg-btn.active')?.textContent.trim(), y: Math.round(scrollY) }`)
  assert(s.day === '2' && s.st === 'Mandø' && Math.abs(s.y - 900) <= 30, `after reload: ${JSON.stringify(s)}`)
})

test('new design: station toggle switches the data, leaves the site-wide choice alone', async () => {
  await reset('/', { design: 'new' })
  const before = await evaluate(`return [...document.querySelectorAll('.rows li.row .val')].slice(0, 40).map(v => v.textContent.trim()).join(',')`)
  await click('.seg .seg-btn:nth-of-type(2)')
  await waitFor(`document.querySelector('.seg .seg-btn.active')?.textContent.trim() === 'Mandø'`, 'Mandø active')
  await waitFor(`[...document.querySelectorAll('.rows li.row .val')].slice(0, 40).map(v => v.textContent.trim()).join(',') !== ${JSON.stringify(before)}`, 'rows to change with the station')
  const s = await evaluate(`return { key: sessionStorage.getItem('dataPage.station'), site: localStorage.getItem('stations') }`)
  assert(s.key === MANDO, `sessionStorage station ${s.key}`)
  assert(s.site === null, `site-wide station choice changed: ${s.site}`)
})

test('station and day carry over when switching design', async () => {
  await reset('/')
  await click('.controls .seg-btn:nth-of-type(2)')
  await evaluate(`const s = document.querySelector('select.select'); s.value = '2'; s.dispatchEvent(new Event('change'))`)
  await waitFor(`document.querySelector('.rows li.row .time')?.textContent.trim() === '00.00'`, 'day +2')
  await evaluate(`window.scrollTo(0, 0)`)
  await click('.design-menu .burger')
  await waitFor(`!!document.querySelector('.design-menu .panel')`, 'menu')
  await click('.design-menu .option:nth-of-type(2)')
  await waitFor(`!!document.querySelector('.dock') && document.querySelectorAll('.rows li.row').length > 0`, 'new design')
  const s = await evaluate(`return { st: document.querySelector('.seg .seg-btn.active')?.textContent.trim(), day: document.querySelector('.day-pick select').value, first: document.querySelector('.rows li.row .time').textContent.trim() }`)
  assert(s.st === 'Mandø' && s.day === '2' && s.first === '00.00', `new design after switch: ${JSON.stringify(s)}`)
  // and back
  await evaluate(`window.scrollTo(0, 0)`)
  await pickDay(3)
  await click('.seg .seg-btn:nth-of-type(1)')
  await click('.design-menu .burger')
  await waitFor(`!!document.querySelector('.design-menu .panel')`, 'menu')
  await click('.design-menu .option:nth-of-type(1)')
  await waitFor(`!document.querySelector('.dock') && document.querySelectorAll('.rows li.row').length > 0`, 'current design')
  const c = await evaluate(`return { st: document.querySelector('.controls .seg-btn.active')?.textContent.trim(), day: document.querySelector('select.select').value }`)
  assert(c.st === 'Ribe Kammersluse' && c.day === '3', `current design after switch back: ${JSON.stringify(c)}`)
})

test('new design: chosen day survives a reload, opened at its first row', async () => {
  await reset('/', { design: 'new' })
  await pickDay(2)
  await goto('/')
  await waitFor(`document.querySelectorAll('.rows li.row').length > 0`, 'rows after reload')
  await sleep(500)
  const s = await evaluate(`return { day: document.querySelector('.day-pick select').value, first: document.querySelector('.rows li.row .time').textContent.trim(), firstTop: document.querySelector('.rows li.row').getBoundingClientRect().top }`)
  assert(s.day === '2' && s.first === '00.00', `after reload: ${JSON.stringify(s)}`)
  assert(s.firstTop > 0 && s.firstTop < 200, `day not opened at its first row (top ${s.firstTop})`)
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

test('dock: text in it cannot be selected', async () => {
  await reset('/', { design: 'new' })
  const us = await evaluate(`const c = getComputedStyle(document.querySelector('.dock')); return c.userSelect || c.webkitUserSelect`)
  assert(us === 'none', `user-select: ${us}`)
})

test('day picker: no focus outline', async () => {
  await reset('/', { design: 'new' })
  const o = await evaluate(`const s = document.querySelector('.day-pick select'); s.focus();
    const st = getComputedStyle(s).outlineStyle; s.blur(); return st`)
  assert(o === 'none', `outline ${o}`)
})

test('tinted: "now" pill colour matches the verdict /status shows', async () => {
  // /status renders the same station's state through StatusHero (.verdict.<state>):
  // an independent read of the state to check the pill's colour mapping against.
  await reset('/status', { rows: false })
  const state = await waitFor(`(() => { const v = document.querySelector('.verdict'); return v && ['safe','caution','approaching','unsafe','unknown'].find(c => v.classList.contains(c)) })()`, '/status verdict')
  const expected = { safe: 'safe', caution: 'caution', approaching: 'caution', unsafe: 'unsafe', unknown: 'unknown' }[state]
  await reset('/', { design: 'new' })
  const tone = await evaluate(`return [...document.querySelector('.ctx .now').classList].find(c => c.startsWith('tone-'))?.slice(5)`)
  assert(tone === expected, `/status says ${state}, so the pill should be ${expected}, but it is ${tone}`)
})

test('verdict colour mapping, all five states', async () => {
  // The real module, loaded through the dev server.
  await viewport(375)
  await goto('/login')
  const got = await evaluate(`const m = await import('/src/lib/verdictTone.ts');
    return ['safe', 'caution', 'approaching', 'unsafe', 'unknown'].map(s => m.verdictTone(s))`)
  const want = ['safe', 'caution', 'caution', 'unsafe', 'unknown']
  assert(JSON.stringify(got) === JSON.stringify(want), `mapping ${got} (want ${want})`)
})

test('tinted: pill background is that tone, refresh has no dot', async () => {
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
  await waitNudge()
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
  await waitNudge()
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

test('swipe: a quick short flick does not change day', async () => {
  // The accident a user hit: a fast ~50 px slide. It never reaches the arm
  // distance, so it must spring back however fast it is.
  await reset('/', { design: 'new' })
  await waitNudge()
  await drag(300, 245, 420, { steps: 4 }) // 55 px in ~64 ms
  await sleep(400)
  assert((await selectedDay()) === 'I dag', `day changed to ${await selectedDay()}`)
  // A deliberate swipe of the same speed that does reach the arm distance
  // still switches.
  await drag(320, 150, 420, { steps: 4 }) // 170 px in ~64 ms
  await waitFor(`document.querySelector('.day-pick select').selectedOptions[0].text === 'I morgen'`, 'fast long swipe to tomorrow')
})

test('swipe: a long way to the switch point, the label shows progress, dragging back cancels', async () => {
  await reset('/', { design: 'new' })
  await waitNudge()
  const y = 420
  const hint = () => evaluate(`const h = document.querySelector('.swipe-hint.next'); return {
    op: parseFloat(h.style.opacity || '0'),
    fill: parseFloat((h.querySelector('.swipe-fill').style.transform.match(/scaleX\\(([\\d.]+)/) ?? [])[1] ?? 'NaN'),
    armed: h.classList.contains('armed'),
  }`)
  const moveTo = async (x) => { await touch('touchMove', x, y); await sleep(30) }
  await touch('touchStart', 340, y)
  for (const x of [330, 315, 300, 285, 270, 255, 240]) await moveTo(x) // 100 px of finger
  const early = await hint()
  // 100 − 24 dead zone = 76 of 120: label readable, fill part-way, not armed.
  assert(early.op === 1, `label not fully shown after 100 px: opacity ${early.op}`)
  assert(!early.armed, 'armed after only 100 px')
  assert(early.fill > 0.5 && early.fill < 0.75, `fill ${early.fill}, expected ~0.63`)
  for (const x of [225, 210, 195, 185]) await moveTo(x) // 155 px
  const ready = await hint()
  assert(ready.armed && ready.fill === 1, `not armed after 155 px: ${JSON.stringify(ready)}`)
  for (const x of [200, 220, 240]) await moveTo(x) // back to 100 px
  const back = await hint()
  assert(!back.armed && back.fill < 0.75, `dragging back did not disarm: ${JSON.stringify(back)}`)
  await touch('touchEnd', 240, y)
  await sleep(400)
  assert((await selectedDay()) === 'I dag', `released after dragging back, but day changed to ${await selectedDay()}`)
})

test('swipe: a diagonal scroll does not move the rows sideways', async () => {
  // 3 px across for every 2 px down: more sideways than not, but not
  // clearly sideways, so it must stay a scroll.
  await reset('/', { design: 'new' })
  await waitNudge()
  await touch('touchStart', 320, 600)
  for (let i = 1; i <= 12; i++) {
    await touch('touchMove', 320 - i * 12, 600 - i * 8)
    await sleep(16)
  }
  const t = await evaluate(`return document.querySelector('.views').style.transform`)
  await touch('touchEnd', 176, 504)
  await sleep(400)
  assert(!t, `rows moved sideways during a diagonal scroll: ${t}`)
  assert((await selectedDay()) === 'I dag', `day changed to ${await selectedDay()}`)
})

test('swipe: a scroll that drifts sideways at first does not start a swipe', async () => {
  // A real thumb scroll: the first ~20 px go mostly sideways, then it heads
  // down. The old 10 px decision locked that as a swipe.
  await reset('/', { design: 'new' })
  await waitNudge()
  const path = [[-8, -3], [-14, -5], [-20, -7], [-23, -16], [-26, -40], [-28, -80], [-30, -130], [-32, -180]]
  // Count touchmoves the page cancels (a cancelled one stops the browser's
  // scroll). Measuring scrollY doesn't work here: desktop Chrome rails a
  // touch scroll to its first direction, which this path starts sideways.
  await evaluate(`window.__blocked = 0; window.addEventListener('touchmove', (e) => { if (e.defaultPrevented) window.__blocked++ })`)
  await touch('touchStart', 300, 600)
  const moved = []
  for (const [dx, dy] of path) {
    await touch('touchMove', 300 + dx, 600 + dy)
    await sleep(16)
    moved.push(await evaluate(`return document.querySelector('.views').style.transform`))
  }
  await touch('touchEnd', 268, 420)
  await sleep(400)
  assert(moved.every((t) => !t), `rows moved sideways: ${moved.filter(Boolean)[0]}`)
  assert((await selectedDay()) === 'I dag', `day changed to ${await selectedDay()}`)
  const blocked = await evaluate(`return window.__blocked`)
  assert(blocked === 0, `the page blocked the scroll on ${blocked} touchmoves`)
})

test('swipe: the rows stay put inside the dead zone, then follow without a jump', async () => {
  await reset('/', { design: 'new' })
  await waitNudge()
  await touch('touchStart', 300, 420)
  const xs = []
  for (const dx of [8, 16, 22, 30, 40]) {
    await touch('touchMove', 300 - dx, 420)
    await sleep(16)
    xs.push(await evaluate(`return document.querySelector('.views').style.transform`))
  }
  await touch('touchEnd', 260, 420)
  await sleep(400)
  assert(xs.slice(0, 3).every((t) => !t), `rows moved inside the dead zone: ${xs.slice(0, 3)}`)
  const px = (t) => Math.abs(parseFloat((t.match(/translateX\((-?[\d.]+)px/) ?? [])[1] ?? 'NaN'))
  // 30 px of finger travel = 6 px past the dead zone; damped, so a few px.
  assert(px(xs[3]) > 0 && px(xs[3]) < 8, `rows jumped when the swipe started: ${xs[3]}`)
  assert((await selectedDay()) === 'I dag', `day changed to ${await selectedDay()}`)
})

test('swipe: vertical scrolling does not change day', async () => {
  await reset('/', { design: 'new' })
  await waitNudge()
  await touch('touchStart', 200, 600)
  for (let i = 1; i <= 10; i++) {
    await touch('touchMove', 204, 600 - i * 30)
    await sleep(16)
  }
  await touch('touchEnd', 204, 300)
  await sleep(400)
  assert((await selectedDay()) === 'I dag', `day changed to ${await selectedDay()}`)
  const st = await evaluate(`return { y: scrollY, t: document.querySelector('.views').style.transform }`)
  assert(st.y > 100, `the page did not scroll (scrollY ${st.y})`)
  assert(!st.t, `rows moved sideways during a vertical scroll: ${st.t}`)
})

test('swipe right goes back a day; no swipe past the first or last day', async () => {
  await reset('/', { design: 'new' })
  await waitNudge()
  await pickDay(1)
  await drag(60, 230, 420)
  await waitFor(`document.querySelector('.day-pick select').value === '0'`, 'swipe right back to today')
  // first day: nothing to go back to
  await pickDay(-1)
  const prevHint = await evaluate(`return !!document.querySelector('.swipe-hint.prev')`)
  assert(!prevHint, 'a "previous day" label exists on the first day')
  await drag(60, 230, 420)
  await sleep(400)
  assert((await evaluate(`return document.querySelector('.day-pick select').value`)) === '-1', 'moved before the first day')
  // last day: nothing ahead, and no "Videre til"
  await pickDay(5)
  const cont = await evaluate(`return !!document.querySelector('.continue')`)
  assert(!cont, '"Videre til" shown on the last day')
  await drag(320, 150, 420)
  await sleep(400)
  assert((await evaluate(`return document.querySelector('.day-pick select').value`)) === '5', 'moved past the last day')
})

test('changing day never widens the page (no zoom-out flash)', async () => {
  await reset('/', { design: 'new' })
  await waitNudge()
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
  assert(/^Tjekket lige nu · intet nyt$|^Opdateret · målt for .+ siden$/.test(toast), `toast "${toast}"`)
  const t = await rect('.toast')
  const d = await rect('.dock')
  assert(t.bottom <= d.top, 'toast overlaps the dock')
})

test('refresh that fails shows the error toast', async () => {
  await reset('/', { design: 'new' })
  await cdp.send('Network.enable')
  await cdp.send('Network.setBlockedURLs', { urls: ['*supabase.co*', '*/api/conditions*'] })
  try {
    await click('.ctx .fresh')
    await waitFor(`!!document.querySelector('.toast')`, 'toast')
    const s = await evaluate(`const t = document.querySelector('.toast'); return { text: t.textContent.trim(), err: t.classList.contains('is-err') }`)
    assert(s.err && /^Kunne ikke opdatere/.test(s.text), `failure toast: ${JSON.stringify(s)}`)
  } finally {
    await cdp.send('Network.setBlockedURLs', { urls: [] })
  }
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

test('dock bottom padding: none in Safari, even elsewhere, clear of the indicator at home', async () => {
  // Emulates an iPhone with a 34 px home-indicator inset, in different
  // browsers. Safari puts a strip of the page's colour under the page, so the
  // dock has no bottom padding there. Other browsers put their own toolbar
  // there: the space under the buttons must match the space above. As a
  // home-screen app there is no strip, so the dock must clear the indicator.
  const IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)'
  const UA = {
    safari: `${IOS} Version/18.5 Mobile/15E148 Safari/604.1`,
    ipadSafari: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15',
    chrome: `${IOS} CriOS/138.0.7204.156 Mobile/15E148 Safari/604.1`,
    firefox: `${IOS} FxiOS/140.0 Mobile/15E148 Safari/605.1.15`,
    edge: `${IOS} Version/18.0 EdgiOS/138.0.3351.83 Mobile/15E148 Safari/605.1.15`,
    homeScreen: `${IOS} Mobile/15E148`,
  }
  const { userAgent: original } = await cdp.send('Browser.getVersion')
  const measure = async (ua, inset = 0) => {
    await cdp.send('Emulation.setUserAgentOverride', { userAgent: ua })
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { bottom: inset } })
    await reset('/', { design: 'new' })
    const dock = await rect('.dock')
    const now = await rect('.ctx .now')
    const pad = await evaluate(`return getComputedStyle(document.querySelector('.dock')).paddingBottom`)
    return { above: now.top - dock.top, below: dock.bottom - now.bottom, pad, atEdge: near(dock.bottom, 812, 1) }
  }
  let script = null
  try {
    for (const name of ['safari', 'ipadSafari']) {
      const m = await measure(UA[name], 34)
      assert(m.atEdge, `${name}: dock not at the bottom edge`)
      assert(m.pad === '0px', `${name}: dock padding ${m.pad}, expected 0px`)
      assert(m.below <= 5, `${name}: ${m.below}px below the buttons`)
      assert(m.above >= 9 && m.above <= 13, `${name}: ${m.above}px above the buttons`)
    }
    for (const name of ['chrome', 'firefox', 'edge']) {
      const m = await measure(UA[name])
      assert(m.pad === '6px', `${name}: dock padding ${m.pad}, expected 6px`)
      assert(near(m.above, m.below, 1), `${name}: ${m.above}px above the buttons, ${m.below}px below`)
    }
    // Chrome can't emulate `display-mode: standalone`, so set the iPhone's own
    // home-screen flag before the page's scripts run.
    const { identifier } = await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `Object.defineProperty(Navigator.prototype, 'standalone', { get: () => true, configurable: true })`,
    })
    script = identifier
    for (const name of ['homeScreen', 'safari']) {
      const app = await measure(UA[name], 34)
      assert(await evaluate(`return navigator.standalone === true`), 'home-screen flag not set')
      assert(app.pad === '26px', `home-screen (${name} UA): dock padding ${app.pad}, expected 26px (34 inset − 8)`)
      // The indicator sits in the bottom ~13 px; the 44 px tap area reaches
      // 2 px below the drawn button, so the button must end well above it.
      assert(app.below >= 26, `home-screen: only ${app.below}px under the buttons`)
    }
  } finally {
    if (script) await cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: script })
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: {} })
    await cdp.send('Emulation.setUserAgentOverride', { userAgent: original })
  }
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
    await waitFor(`!!document.querySelector('.verdict h1')?.textContent.trim()`, `${p} verdict`)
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

test('all 7 locales have every public string that English has', async () => {
  // admin.* and preview.* are only seen by admins and have only ever been
  // translated into da/en; everything else must exist in every locale.
  const flat = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? flat(v, p + k + '.') : [p + k]))
  const load = (l) => JSON.parse(readFileSync(new URL(`../src/i18n/locales/${l}.json`, import.meta.url), 'utf8'))
  const en = flat(load('en')).filter((k) => !/^(admin|preview)\./.test(k))
  const missing = []
  for (const l of ['da', 'de', 'nl', 'fr', 'es', 'zh']) {
    const have = new Set(flat(load(l)))
    for (const k of en) if (!have.has(k)) missing.push(`${l}:${k}`)
  }
  assert(!missing.length, `missing: ${missing.slice(0, 10).join(', ')}${missing.length > 10 ? ` (+${missing.length - 10})` : ''}`)
})

test('all 7 languages, both designs: no missing-string warnings, raw keys or {placeholders}', async () => {
  for (const design of ['classic', 'new'])
    for (const loc of ['da', 'en', 'de', 'nl', 'fr', 'es', 'zh']) {
      await viewport(375)
      await goto('/login')
      await evaluate(`localStorage.clear(); sessionStorage.clear(); localStorage.setItem('locale','${loc}'); localStorage.setItem('design','${design}')`)
      i18nWarnings.length = 0
      await goto(design === 'new' ? '/next3?offline=1' : '/')
      await waitFor(`document.querySelectorAll('.rows li.row').length > 0`, `${loc} rows`)
      await evaluate(`document.querySelector('.design-menu .burger').click()`)
      await waitFor(`!!document.querySelector('.design-menu .panel')`, `${loc} menu`)
      await sleep(200)
      const txt = await evaluate(`return document.body.innerText`)
      const raw = txt.match(/\b(next|design|data|common|footer|verdict|notice|app|notify)\.[a-zA-Z.]+\b|\{[a-z]+\}/g)
      assert(!raw, `${design} ${loc}: raw strings ${raw}`)
      assert(!i18nWarnings.length, `${design} ${loc}: ${i18nWarnings[0]}`)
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
  // vue-i18n warns in dev when a key is missing or falls back to English.
  cdp.on('Runtime.consoleAPICalled', (p) => {
    const text = p.args.map((a) => a.value ?? a.description ?? '').join(' ')
    if (/intlify|Not found '|Fall back to/.test(text)) i18nWarnings.push(text.slice(0, 200))
  })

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
