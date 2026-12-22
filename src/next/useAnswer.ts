import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { Crossings } from './useCrossings'

/**
 * The one answer both proposals open with: can I drive now, and until or from
 * when. Always a plain instruction, never a bare time or a colour to decode.
 */
export function useAnswer(model: Crossings) {
  const { t } = useI18n()
  const { live, status, loading, limit, rangeEnd, levelAt, dayName, dayLabel, time, duration, signed } = model

  return computed(() => {
    const m = live.value
    const none = (title: string, level = '') => ({ can: null, badge: '', title, sub: '', level })
    if (!m) return loading.value ? null : none(t('nv.unknownTitle'))
    const level =
      m.level === null
        ? ''
        : t(status.value?.dataFresh ? 'nv.level' : 'nv.computedLevel', { cm: signed(m.level), limit: signed(limit.value) })
    const no = (title: string, sub: string) => ({ can: false, badge: t('nv.cannotNow'), title, sub, level })

    if (m.phase === 'unknown') return none(t('nv.unknownTitle'))
    if (m.window) {
      const w = m.window
      const yes = (title: string, sub: string) => ({ can: true, badge: t('nv.canNow'), title, sub, level })
      if (!w.openEnded)
        return yes(t('nv.latest', { time: withDay(w.deadline) }), t('nv.goSub', { duration: duration(w.deadline - m.t) }))
      // Open to the end of the forecast is an answer; a forecast cut short isn't.
      return w.end >= rangeEnd.value ? yes(t('nv.noEnd'), '') : none(t('nv.noForecast'), level)
    }
    if (!m.next)
      return levelAt(m.t + 12 * 3_600_000) === null ? none(t('nv.noForecast'), level) : no(t('nv.noneTitle'), t('nv.noneBody'))
    if (m.next.start <= m.t) return no(t('nv.waitABit'), t('verdict.approachingSoon'))
    const close = m.level !== null && m.level > limit.value - 25
    const reason = { flooded: 'nv.floodedSub', late: 'nv.lateSub' }[m.phase as string] ?? (close ? 'nv.closeSub' : 'nv.waitSub')
    const sub = t(reason, { duration: duration(m.next.start - m.t) })
    return no(t('nv.wait', { time: withDay(m.next.start) }), m.next.tideOnly ? `${sub} ${t('nv.provisional')}` : sub)
  })

  function withDay(ms: number): string {
    return dayName(ms) === t('common.today') ? time(ms) : `${dayLabel(ms)} ${time(ms)}`.replace(/ /g, '\u00a0')
  }
}
