# Phone app

The website's own pages in a native shell (Capacitor), plus native widgets.
iPhone and Android use the same pages and the same widget feed.

- **Pages:** `npm run sync` builds the site with `--mode app` (`.env.app`) into `www/` and copies it
  into `ios/`. In the app, `/` is the same front page as on the site, with one menu (`DesignMenu.vue`) behind a button
  that sits at the same spot on every page: page, light/dark/system (`src/lib/theme.ts`), language, and help with the widgets (`WidgetHelp.vue`; on Android one tap, `HomeWidgets.kt`). Data comes from the live `/api/conditions`.
- **Widget:** SwiftUI in `ios/App/MandoWidget/`. It reads `/api/widget` (`api/widget.ts`,
  `src/lib/widget.ts`), where the server has already worked out what to say and when. No safety logic in
  Swift. After `validUntil` (90 minutes after the oldest number used) it stops giving an answer.
- **Two designs** people choose between where they add a widget: the poster (`Poster.swift`, same drawing as the
  printed sign) and the clock (`Dial.swift`). Same answer, same words; only the drawing differs.
- **What the poster shows largest** is the water level as measured, with the time in the strip; on Android the widget's
  settings can turn it round (`StationActivity.kt`). The iPhone poster still has the time largest.
- **An opening is never announced as open** until a measurement confirms it; until then it says "check first".
- **Build and pictures without a Mac:** put `[build app]` in a commit message and `.github/workflows/mobile.yml` builds on GitHub's macOS runner, draws
  every widget state, puts the widgets on a simulator's Home Screen and uploads it all as `pictures`.
- **Android:** Kotlin in `android/app/src/main/java/.../widget/`, one file per design as on the iPhone. The
  widget is drawn as a picture (`Poster.kt`, `Clock.kt`), with the same words for screen readers. `Widgets.kt`
  fetches every 15 minutes and redraws from the saved feed when the answer changes, so it goes quiet on time
  without coverage too. `[build android]` in a commit message builds it on a Linux runner, tries it on an
  emulator (`android/try.sh`) and keeps the unsigned app beside the pictures.
- **Google Play:** the build also makes `app-release.aab`. It is signed outside GitHub with the upload key, which is not in this repository. `public/privatliv.html` is the privacy policy for app and site; keep it true when the app starts sending or storing anything new.
- **Not there yet:** signing and TestFlight (needs an Apple Developer account), notifications.
