import type { Plugin } from 'vite'
import about from './about.da.json'
import { TIDE_YEAR } from '../src/tide-pages/layout'
import tides from '../src/tide-pages/tides-2027.json'
import { yearPage, type TideYear } from '../src/tide-pages/year'

/**
 * Crawlable copy for "/": an intro + FAQ rendered as plain HTML *after*
 * `#app`, so search engines and AI crawlers that don't run JavaScript
 * (GPTBot, PerplexityBot, ClaudeBot, Bing's AI) can read what the site is.
 *
 * One source (about.da.json) feeds both the visible section and the FAQPage
 * JSON-LD, so the two can never drift — Google requires structured data to
 * match visible text.
 *
 * UX constraints (from the UX review): it sits below the app, never inside
 * #app (Vue would replace it) and never above the fold before mount (#app
 * reserves a viewport of height); it is hidden on non-public routes
 * (/display kiosk, /admin, /login, /status) and padded clear of the new
 * design's bottom dock. It is never hidden from visitors on "/" (cloaking).
 */

const SITE = 'https://www.xn--krtilmand-l8ai.dk/'

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

type Faq = (typeof about.faq)[number] & { link?: { text: string; url: string } }

// An optional link after an answer (e.g. the road on Google Maps). The same
// anchor goes into the FAQPage answer, which allows <a> in its text.
function linkHtml(f: Faq): string {
  if (!f.link) return ''
  return ` <a href="${esc(f.link.url)}" target="_blank" rel="noopener">${esc(f.link.text)}</a>`
}

function sectionHtml(): string {
  // #seo-today: today's crossing windows, filled in by FrontPage.vue once the
  // data is there. Google runs the page's JavaScript, so it can read them.
  const intro = about.intro.paragraphs
    .map((p, i) => `<p>${esc(p)}</p>${i === 0 ? '<p id="seo-today" hidden></p>' : ''}`)
    .join('')
  const faq = about.faq
    .map((f) => `<h3>${esc(f.q)}</h3><p>${esc(f.a)}${linkHtml(f)}</p>`)
    .join('')
  return (
    `<section id="seo-info" lang="da" aria-labelledby="seo-info-title">` +
    `<h2 id="seo-info-title">${esc(about.intro.heading)}</h2>${intro}` +
    `<p><a href="${SITE}tidevand">Tidevand ved Mandø i dag</a> · <a href="${SITE}tidevand-${TIDE_YEAR}">Tidevandstabel ${TIDE_YEAR}</a></p>` +
    `<h2>${esc(about.faqHeading)}</h2>${faq}` +
    `</section>`
  )
}

function jsonLd(): string {
  const graph = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebSite',
        '@id': `${SITE}#website`,
        url: SITE,
        name: 'Kør til Mandø',
        inLanguage: 'da',
      },
      {
        '@type': 'WebApplication',
        '@id': `${SITE}#app`,
        url: SITE,
        name: 'Kør til Mandø',
        description:
          'Aktuel vandstand, tidevand og vejledende tidsrum for overfarten ad Låningsvejen til Mandø, baseret på data fra DMI.',
        applicationCategory: 'TravelApplication',
        operatingSystem: 'Any',
        isAccessibleForFree: true,
        inLanguage: ['da', 'en', 'de', 'nl', 'fr', 'es', 'zh'],
        about: { '@id': `${SITE}#mando` },
      },
      {
        '@type': 'Place',
        '@id': `${SITE}#mando`,
        name: 'Mandø',
        description:
          'Tidevandsø i Vadehavet, der kun kan nås i bil ad Låningsvejen ved lavvande.',
        geo: { '@type': 'GeoCoordinates', latitude: 55.28, longitude: 8.56 },
        sameAs: ['https://en.wikipedia.org/wiki/Mand%C3%B8'],
      },
      {
        '@type': 'FAQPage',
        '@id': `${SITE}#faq`,
        inLanguage: 'da',
        mainEntity: about.faq.map((f) => ({
          '@type': 'Question',
          name: f.q,
          acceptedAnswer: { '@type': 'Answer', text: f.a + linkHtml(f) },
        })),
      },
    ],
  }
  // `</` can't appear inside a <script>; escape defensively.
  return JSON.stringify(graph).replace(/</g, '\\u003c')
}

export function seoContent(): Plugin {
  return {
    name: 'seo-content',
    transformIndexHtml(html) {
      return html
        .replace('<!--seo-section-->', sectionHtml())
        .replace(
          '<!--seo-jsonld-->',
          `<script type="application/ld+json">${jsonLd()}</script>`,
        )
    },
  }
}

/** /tidevand-<year> as a plain HTML file next to index.html (vercel.json drops the .html). */
export function tideYearPage(): Plugin {
  return {
    name: 'tide-year-page',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: `tidevand-${tides.year}.html`, source: yearPage(tides as unknown as TideYear) })
    },
  }
}
