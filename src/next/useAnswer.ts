import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { Crossings } from './useCrossings'

/**
 * The one answer both proposals open with: can I drive now, and until or from
 * when. Always a plain instruction, never a bare time or a colour to decode.
 */
export function useAnswer(model: Crossings) {
  const { t } = useI18n()
  const { live, limit, dayName, time, duration, signed } = model

  return computed(() => {
    const m = live.value
    if (!m) return null
    const level =
      m.level === null
        ? ''
        : t('nv.level', { cm: signed(m.level), limit: signed(limit.value) })
    const no = (title: string, sub: string) => ({ can: false, badge: t('nv.cannotNow'), title, sub, level })

    if (m.phase === 'unknown') return { can: null, badge: '', title: t('nv.unknownTitle'), sub: '', level }
    if (m.window) {
      const w = m.window
      return {
        can: true,
        badge: t('nv.canNow'),
        title: w.openEnded ? t('nv.noEnd') : t('nv.latest', { time: withDay(w.deadline) }),
        sub: w.openEnded ? '' : t('nv.goSub', { duration: duration(w.deadline - m.t) }),
        level,
      }
    }
    if (!m.next) return no(t('nv.noneTitle'), t('nv.noneBody'))
    if (m.next.start <= m.t) return no(t('nv.waitABit'), t('verdict.approachingSoon'))
    const reason = m.phase === 'flooded' ? 'nv.floodedSub' : m.phase === 'late' ? 'nv.lateSub' : 'nv.waitSub'
    return no(t('nv.wait', { time: withDay(m.next.start) }), t(reason, { duration: duration(m.next.start - m.t) }))
  })

  function withDay(ms: number): string {
    const day = dayName(ms)
    return day === t('common.today') ? time(ms) : `${day.toLocaleLowerCase()} ${time(ms)}`
  }
}
