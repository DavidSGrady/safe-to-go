/**
 * What is counted when a visitor uses something on the front page. A total per
 * day and name, nothing about who (see "Visitor counting" in CLAUDE.md).
 *
 * One list for both sides: api/visit.ts refuses names that are not here, so it
 * imports this file and this file must import nothing. A new name needs no
 * migration.
 */
export const USES = [
  'menu',
  'design-classic',
  'design-new',
  'design-short',
  'design-calendar',
  'theme',
  'language',
  'day-yesterday',
  'day-1',
  'day-2',
  'day-3',
  'day-4',
  'day-5',
  'station-mando',
  'station-ribe',
  'now',
  'refresh',
  'faq',
] as const

export type Use = (typeof USES)[number]

/** The day a visitor moved to, counted from today. Going back to today is not counted. */
export function dayUse(offset: number): Use | null {
  const name = offset === -1 ? 'day-yesterday' : `day-${offset}`
  return USES.find((u) => u === name) ?? null
}

export function stationUse(stationId: string): Use {
  return stationId === '9007101' ? 'station-mando' : 'station-ribe'
}
