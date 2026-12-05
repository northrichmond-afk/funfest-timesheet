// PonchoPay webhook receiver (Supabase Edge Function "ponchopay-webhook", Verify JWT: off).
// PonchoPay calls  …/functions/v1/ponchopay-webhook?org=<franchisee id>&event=<completed|in_bank|…>
// Each call is signed: header "signature" = base64url(HMAC-SHA256(raw body, integration key)).
// The key is the franchisee's, saved on Admin › Settings (recon_secrets.pp_key). Valid events go into pp_events.
import { createClient } from 'jsr:@supabase/supabase-js@2';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const enc = new TextEncoder();

async function hmac(key: string, body: string): Promise<string> {
  const k = await crypto.subtle.importKey('raw', enc.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(body)));
  return btoa(String.fromCharCode(...sig)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function same(a: string, b: string): boolean {   // constant-time compare
  if (a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
const say = (status: number, text: string) => new Response(text, { status, headers: { 'content-type': 'text/plain' } });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return say(200, 'Fun Fest PonchoPay receiver');
  const url = new URL(req.url);
  const org = url.searchParams.get('org') || '';
  if (!/^[0-9a-f-]{36}$/i.test(org)) return say(400, 'missing org');
  const body = await req.text();
  const { data: s, error } = await db.from('recon_secrets').select('pp_key').eq('org_id', org).maybeSingle();
  if (error) return say(500, 'database error');
  if (!s?.pp_key) return say(401, 'no key saved');
  const got = (req.headers.get('signature') || '').trim().replace(/=+$/, '');
  if (!got || !same(got, await hmac(s.pp_key, body))) return say(401, 'bad signature');
  let payload: Record<string, unknown>;
  try { payload = JSON.parse(body); } catch { return say(400, 'not JSON'); }
  const p = (payload.payment ?? payload.data ?? payload) as Record<string, unknown>;
  const reference = String(p?.reference ?? payload.reference ?? '') || null;
  const event = url.searchParams.get('event') || String(payload.event ?? payload.type ?? '') || null;
  const { error: e2 } = await db.from('pp_events').insert({ org_id: org, event, reference, payload });
  if (e2) return say(500, 'could not save');
  return say(200, 'ok');
});
