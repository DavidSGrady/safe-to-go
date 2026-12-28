import { fileURLToPath, URL } from 'node:url'
import { execSync } from 'node:child_process'
import { defineConfig, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'
import { seoContent, tideYearPage } from './seo/plugin'

// Baked into the bundle at build time so /admin can show which commit is live
// and when it was built — a quick way to confirm a deploy actually shipped.
function resolveCommit(): string {
  // Vercel exposes the commit SHA to the build; fall back to local git.
  if (process.env.VERCEL_GIT_COMMIT_SHA) return process.env.VERCEL_GIT_COMMIT_SHA
  try {
    return execSync('git rev-parse HEAD').toString().trim()
  } catch {
    return 'unknown'
  }
}

/** The phone app has its fonts inside (src/assets/app-fonts.css), so its page asks Google for nothing. */
const ownFonts: Plugin = {
  name: 'own-fonts',
  transformIndexHtml: (html) => html.replace(/\s*<link\s[^>]*fonts\.(googleapis|gstatic)\.com[^>]*>/g, ''),
}

export default defineConfig(({ mode }) => ({
  define: {
    __COMMIT_SHA__: JSON.stringify(resolveCommit()),
    __BUILD_TIME__: JSON.stringify(new Date().toISOString()),
  },
  plugins: [vue(), seoContent(), ...(mode === 'app' ? [ownFonts] : [tideYearPage()])],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    port: 5173,
  },
}))
