import type { SafetyState } from './types'

/** The colour family for a safety state: the --verdict-<tone>-* tokens. */
export type VerdictTone = 'safe' | 'caution' | 'unsafe' | 'unknown'

/**
 * Safety state → colour. "Approaching" (falling, a window opens within the
 * hour) shares caution's amber: it is not safe yet, but nearly.
 */
export function verdictTone(state: SafetyState | null | undefined): VerdictTone {
  switch (state) {
    case 'safe':
      return 'safe'
    case 'caution':
    case 'approaching':
      return 'caution'
    case 'unsafe':
      return 'unsafe'
    default:
      return 'unknown'
  }
}
