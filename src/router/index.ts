import { createRouter, createWebHistory, START_LOCATION } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { hasSupabase, isApp } from '@/lib/supabase'
import { recordPageview } from '@/lib/analytics'
import { i18n } from '@/i18n'
import FrontPage from '@/pages/FrontPage.vue'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    // The raw-data page is the public front page while the verdict page is
    // still being iterated on with users. Old /data links keep working.
    // FrontPage shows it, or another page for visitors who picked one in the
    // Design menu.
    { path: '/', name: 'home', component: FrontPage },
    // The phone app (mobile/) has the front page and its menu, nothing else.
    ...(isApp ? [{ path: '/:pathMatch(.*)*', redirect: '/' }] : []),
    { path: '/data', redirect: '/' },
    {
      path: '/status',
      name: 'status',
      component: () => import('@/pages/HomePage.vue'),
    },
    // Prototype pages: only in `npm run dev`, never on the live site (there the
    // catch-all below sends them to `/`). Visitors reach the new design through
    // the Design menu instead. They stay locally for comparing variants and for
    // the offline test (`/next3?offline=1`), which the e2e suite uses.
    ...(import.meta.env.DEV
      ? [
          {
            // Day view with the controls in a bottom dock (day buttons).
            path: '/next',
            name: 'next',
            component: () => import('@/pages/NextPage.vue'),
          },
          {
            // Same, but the dock holds only refresh + "now".
            path: '/next2',
            name: 'next2',
            component: () => import('@/pages/NextPage.vue'),
            props: { compact: true },
          },
          {
            // /next2 with "now" in the safety colour and quieter refresh +
            // day picker: the design offered in the Design menu.
            path: '/next3',
            name: 'next3',
            component: () => import('@/pages/NextPage.vue'),
            props: { compact: true, tinted: true },
          },
        ]
      : []),
    // Proposals for returning visitors, live so they can be tried on a real
    // phone, and reachable from the Design menu at `/`. These URLs are kept out of search by an X-Robots-Tag header
    // (vercel.json), not counted as visits.
    // The first round, dropped as confusing; the links were shared.
    { path: '/next-v2', redirect: '/next-v5' },
    { path: '/next-v3', redirect: '/next-v5' },
    { path: '/next-v4', redirect: '/next-v5' },
    {
      // The answer as one sentence over a picture of the road, then the times.
      path: '/next-v5',
      name: 'next-v5',
      component: () => import('@/pages/NextV5Page.vue'),
    },
    {
      // The day as a calendar: a green block is when you can drive.
      path: '/next-v6',
      name: 'next-v6',
      component: () => import('@/pages/NextV6Page.vue'),
    },
    {
      path: '/login',
      name: 'login',
      component: () => import('@/pages/LoginPage.vue'),
    },
    {
      path: '/admin',
      name: 'admin',
      component: () => import('@/pages/AdminPage.vue'),
      meta: { requiresAdmin: true },
    },
    {
      path: '/display',
      name: 'display',
      component: () => import('@/pages/DisplayPage.vue'),
    },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
})

router.beforeEach(async (to) => {
  if (!to.meta.requiresAdmin) return true
  if (!hasSupabase) return { name: 'login' }
  const auth = useAuthStore()
  await auth.init()
  if (!auth.session) return { name: 'login' }
  return true
})

// Cookieless visit counting. afterEach is the right hook: it covers the initial
// navigation AND every SPA transition with one listener, and it cannot fire on
// the store's 5-minute poll or its visibilitychange refresh, because neither
// navigates. recordPageview() no-ops outside production and in demo mode, and
// only counts the routes in its whitelist.
router.afterEach((to, from) => {
  // The static FAQ below #app (index.html) belongs to the public front page only.
  document.documentElement.classList.toggle('seo-hide', to.name !== 'home' || isApp)
  // Compare `path`, not `fullPath`, so a query-only change is not a second
  // pageview. `from === START_LOCATION` is the first load, which does count.
  if (from !== START_LOCATION && to.path === from.path) return
  // A printed QR code carries its place: /?fra=cafe-plakat. Count it once, then
  // take the tag out of the address, so a bookmark, a reload or a shared link is
  // not counted as another scan. Same path, so the replace is not a pageview.
  const { fra, ...query } = to.query
  recordPageview(to.path, i18n.global.locale.value, typeof fra === 'string' ? fra : '')
  if (fra !== undefined) void router.replace({ path: to.path, query, hash: to.hash })
})

export default router
