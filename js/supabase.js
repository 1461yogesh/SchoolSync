import { SUPABASE_CONFIG, isSupabaseConfigured } from './config.js';

let client = null;

export function getSupabase() {
  if (client) return client;
  if (!isSupabaseConfigured()) {
    throw new Error('Supabase is not configured. Copy .env.example to .env, add your keys, and run node build-env.mjs.');
  }
  if (!window.supabase || typeof window.supabase.createClient !== 'function') {
    throw new Error('Supabase SDK failed to load. Check your internet connection.');
  }
  client = window.supabase.createClient(SUPABASE_CONFIG.url, SUPABASE_CONFIG.anonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  });
  return client;
}
