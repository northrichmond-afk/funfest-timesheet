// Sign-in and database for the private page only. Never import shared/supabase.js here: that's the Fun Fest Hub database.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import { PERSONAL_URL, PERSONAL_KEY } from './config.js';

export const configured = !PERSONAL_URL.includes('YOUR-PROJECT-REF');
export const sb = configured ? createClient(PERSONAL_URL, PERSONAL_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'personal-page-auth' },
}) : null;

export async function signInWithGoogle() {
  const { error } = await sb.auth.signInWithOAuth({ provider: 'google',
    options: { redirectTo: location.origin + location.pathname, queryParams: { prompt: 'select_account' } } });
  if (error) throw error;
}

export async function signOut() {
  await sb.auth.signOut({ scope: 'local' });
  location.reload();
}
