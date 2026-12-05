-- Fun Fest Timesheet — migration 024: PonchoPay receiver self-test (Admin › Settings › PonchoPay › Send test message)
-- Run once in Supabase (after 023): SQL Editor → New query → paste → Run. Safe to run again.
-- Signs a test message with the saved integration key, exactly as PonchoPay does, and sends it to the receiver.
create extension if not exists pgcrypto with schema extensions;

create or replace function pp_webhook_selftest() returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  k text; body text; sig text; resp record;
  url text := 'https://xruuvtnidllhgzplxkny.supabase.co/functions/v1/ponchopay-webhook?org=' || current_org_id() || '&event=selftest';
begin
  if not is_admin() then raise exception 'Only admins can do this'; end if;
  select pp_key into k from recon_secrets where org_id = current_org_id();
  if k is null then return jsonb_build_object('ok', false, 'message', 'Save the PonchoPay integration key first.'); end if;
  body := jsonb_build_object('test', true, 'reference', 'TEST-' || to_char(now(), 'YYYYMMDD-HH24MISS'), 'sent_at', now())::text;
  sig := rtrim(translate(encode(hmac(convert_to(body, 'UTF8'), convert_to(k, 'UTF8'), 'sha256'), 'base64'), '+/', '-_'), '=');
  begin
    perform http_set_curlopt('CURLOPT_TIMEOUT_MS', '15000');
    select * into resp from http(('POST', url, array[http_header('signature', sig)], 'application/json', body)::http_request);
  exception when others then
    return jsonb_build_object('ok', false, 'message', 'Could not reach the receiver: ' || sqlerrm);
  end;
  return jsonb_build_object('ok', resp.status = 200, 'status', resp.status,
    'message', case resp.status
      when 200 then 'Test received ✓ The receiver and the saved key work.'
      when 401 then 'The receiver refused the test (' || coalesce(resp.content, '') || '). Save the key again.'
      when 404 then 'The receiver isn''t deployed (404).'
      else 'The receiver answered ' || resp.status || ': ' || coalesce(resp.content, '') end);
end $$;
revoke all on function pp_webhook_selftest() from public, anon;
grant execute on function pp_webhook_selftest() to authenticated;
