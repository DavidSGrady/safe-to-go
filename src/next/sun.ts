/** Mandø, close enough for sunrise times to the minute. */
const LAT = 55.28
const LON = 8.55
const RAD = Math.PI / 180

/**
 * Sunrise and sunset (ms epoch) at Mandø on the UTC day that contains `noonMs`.
 * Standard sunrise equation; within a couple of minutes at this latitude,
 * which is all the "is it dark?" shading needs.
 */
export function sunTimes(noonMs: number): { rise: number; set: number } {
  const n = Math.round(noonMs / 86_400_000 + 2440587.5 - 2451545.0009 + LON / 360)
  const transit = 2451545.0009 - LON / 360 + n
  const m = (357.5291 + 0.98560028 * (transit - 2451545)) % 360
  const c = 1.9148 * Math.sin(m * RAD) + 0.02 * Math.sin(2 * m * RAD) + 0.0003 * Math.sin(3 * m * RAD)
  const lambda = (m + c + 282.9372) % 360
  const noon = transit + 0.0053 * Math.sin(m * RAD) - 0.0069 * Math.sin(2 * lambda * RAD)
  const sinDec = Math.sin(lambda * RAD) * Math.sin(23.44 * RAD)
  const cosH =
    (Math.sin(-0.833 * RAD) - Math.sin(LAT * RAD) * sinDec) / (Math.cos(LAT * RAD) * Math.cos(Math.asin(sinDec)))
  const half = Math.acos(Math.min(1, Math.max(-1, cosH))) / RAD / 360
  const toMs = (jd: number) => (jd - 2440587.5) * 86_400_000
  return { rise: toMs(noon - half), set: toMs(noon + half) }
}
