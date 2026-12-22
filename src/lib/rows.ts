import type { ForecastPoint, Prediction, Reading, SafetyRules } from './types.js'

export interface ReadingRow {
  observed_at: string
  water_level_cm: number
}

export interface PredictionRow {
  predicted_at: string
  prediction_type: 'minimum' | 'maximum' | '10minutes'
  value_cm: number
}

export interface RulesRow {
  flood_margin_cm: number
  fall_margin_cm: number
  caution_max_cm: number
  crossing_minutes: number
  buffer_minutes: number
  min_window_minutes: number
  wind_adjustment_enabled: boolean
  puddle_warning_enabled: boolean
  puddle_warning_range_cm: number
  playback_speed_pct: number
  day_trip_mode: 'daytrip' | 'return' | 'off'
  min_daytrip_minutes: number
  absolute_min_daytrip_minutes: number
  daytrip_rollover_hour: number
  table_granularity_minutes: number
  updated_at: string
}

export interface ForecastRow {
  forecast_at: string
  value_cm: number
  source: string
  generated_at: string | null
}

/** Raw rows for one station, exactly as `/api/conditions` returns them. */
export interface StationRows {
  readings: ReadingRow[]
  predictions: PredictionRow[]
  forecast: ForecastRow[]
}

export interface ConditionsBundle {
  rules: RulesRow | null
  stations: Record<string, StationRows>
  generatedAt: string
}

// Shared by the cached-bundle path, the direct-Supabase fallback and the
// widget endpoint (api/widget.ts), so they can never drift apart.
export const mapReading = (r: ReadingRow): Reading => ({
  observedAt: r.observed_at,
  levelCm: Number(r.water_level_cm),
})

export const mapPrediction = (p: PredictionRow): Prediction => ({
  predictedAt: p.predicted_at,
  predictionType: p.prediction_type,
  levelCm: Number(p.value_cm),
})

export const mapForecast = (r: ForecastRow): ForecastPoint => ({
  forecastAt: r.forecast_at,
  levelCm: Number(r.value_cm),
  source: r.source,
  generatedAt: r.generated_at,
})

export function mapRules(row: RulesRow): SafetyRules {
  return {
    floodMarginCm: row.flood_margin_cm,
    fallMarginCm: row.fall_margin_cm,
    cautionMaxCm: row.caution_max_cm,
    crossingMinutes: row.crossing_minutes,
    bufferMinutes: row.buffer_minutes,
    minWindowMinutes: row.min_window_minutes,
    windAdjustmentEnabled: row.wind_adjustment_enabled,
    puddleWarningEnabled: row.puddle_warning_enabled,
    puddleWarningRangeCm: row.puddle_warning_range_cm,
    playbackSpeedPct: row.playback_speed_pct,
    dayTripMode: row.day_trip_mode,
    minDaytripMinutes: row.min_daytrip_minutes,
    absoluteMinDaytripMinutes: row.absolute_min_daytrip_minutes,
    daytripRolloverHour: row.daytrip_rollover_hour,
    tableGranularityMinutes: row.table_granularity_minutes,
    updatedAt: row.updated_at,
  }
}
