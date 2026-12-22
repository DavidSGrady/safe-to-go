import { createClient, type SupabaseClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

/** Set only in the phone app, whose pages aren't served from the site itself. */
export const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined) ?? ''
export const isApp = API_BASE !== ''

/** The phone app reads /api/conditions only and carries no Supabase keys. */
export const hasSupabase = !!url && !!anonKey

/** True when there is nowhere to get data from — the app then shows demo data. */
export const isDemoMode = !hasSupabase && !isApp

let client: SupabaseClient | null = null

export function getSupabase(): SupabaseClient {
  if (!hasSupabase) {
    throw new Error('Supabase is not configured')
  }
  if (!client) {
    client = createClient(url!, anonKey!)
  }
  return client
}
