import { showDiagram } from '@/composables/useDesign'

/**
 * Point the front page at a station and day before going there. It keeps both
 * per tab (see DataPage), and without a saved scroll position it always jumps
 * to "now", so another day also needs one.
 */
export function rememberFrontPageDay(stationId: string, offset: number): void {
  showDiagram()
  try {
    sessionStorage.setItem('dataPage.station', stationId)
    sessionStorage.setItem('dataPage.day', String(offset))
    if (offset === 0) sessionStorage.removeItem('dataPage.scroll')
    else sessionStorage.setItem('dataPage.scroll', '0')
  } catch {
    // Storage unavailable: the front page opens on today.
  }
}
