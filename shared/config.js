// Fill these in from Supabase: Project Settings → API.
// The anon (public) key is designed to be public — data is protected by row-level security.
// NEVER put the service_role key here.
export const SUPABASE_URL = 'https://xruuvtnidllhgzplxkny.supabase.co';
export const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InhydXV2dG5pZGxsaGd6cGx4a255Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTM1NTA5NDUsImV4cCI6MjEwOTEyNjk0NX0.sCG2vMQfnimaDbHG_EFI7paK_XfcPjQ7x6pvxelWTwo';

export const APP_NAME = 'Fun Fest Hub';
// Shown to people who need help (e.g. signed in with an email that isn't on a staff list)
export const SUPPORT_EMAIL = 'support@funfesthub.co.uk';
export const SUPPORT_PHONE = '07545 331344';
export const TIMEZONE = 'Europe/London';

// Google OAuth client (Google Cloud › APIs & Services › Credentials, the "Web application" client).
// Public by design. Used by Admin › invoices to send email through Gmail.
export const GOOGLE_CLIENT_ID = '266910778768-0rq0tr3cebfiakeagl9cduja8mfk70hk.apps.googleusercontent.com';
