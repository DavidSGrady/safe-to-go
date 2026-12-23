# Phone app

The website's own pages in a native shell (Capacitor), plus a native widget.
iPhone first; Android uses the same pages and the same widget feed.

- **Pages:** `npm run sync` builds the site with `--mode app` (`.env.app`) into `www/` and copies it
  into `ios/`. In the app, `/` is the `/next-v5` page and data comes from the live `/api/conditions`.
- **Widget:** SwiftUI in `ios/App/MandoWidget/`. It reads `/api/widget` (`api/widget.ts`,
  `src/lib/widget.ts`), where the server has already worked out what to say and when. No safety logic in
  Swift. After `validUntil` (90 minutes after the oldest number used) it stops giving an answer.
- **Two designs** people choose between where they add a widget: the poster (`Poster.swift`, same drawing as the
  printed sign) and the clock (`Dial.swift`). Same answer, same words; only the drawing differs.
- **An opening is never announced as open** until a measurement confirms it; until then it says "check first".
- **Build and pictures without a Mac:** put `[build app]` in a commit message and `.github/workflows/mobile.yml` builds on GitHub's macOS runner, draws
  every widget state, puts the widgets on a simulator's Home Screen and uploads it all as `pictures`.
- **Not there yet:** signing and TestFlight (needs an Apple Developer account), notifications (same), Android.
