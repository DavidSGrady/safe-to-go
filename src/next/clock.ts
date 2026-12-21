const HOUR = 3_600_000
const parts = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Copenhagen',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

function wall(ms: number): { y: number; mo: number; d: number; h: number } {
  const p = Object.fromEntries(parts.formatToParts(ms).map((x) => [x.type, Number(x.value)]))
  return { y: p.year, mo: p.month, d: p.day, h: p.hour }
}

/**
 * ms epoch when clocks at Mandø show `hour`:00 on the calendar day of `refMs`.
 * Uses the offset in force at that hour, so days with a clock change stay right.
 */
export function wallTime(refMs: number, hour: number): number {
  const { y, mo, d } = wall(refMs)
  const utc = Date.UTC(y, mo - 1, d, hour)
  // Denmark is one or two hours ahead of UTC.
  const hit = [utc - 2 * HOUR, utc - HOUR].find((ms) => {
    const w = wall(ms)
    return w.d === d && w.h === hour
  })
  // The hour skipped in spring doesn't exist: use the moment the clock jumps.
  return hit ?? utc - HOUR
}

export const dayStart = (refMs: number): number => wallTime(refMs, 0)
