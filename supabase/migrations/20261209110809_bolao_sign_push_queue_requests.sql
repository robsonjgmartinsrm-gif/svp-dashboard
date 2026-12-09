-- The platform owns the pg_net queue. Never place a reusable private key there.
update bolao_private.push_settings
set dispatch_token = gen_random_uuid()::text || gen_random_uuid()::text;

create or replace function bolao_private.kick_push(force_check boolean) returns void
language plpgsql security definer set search_path='' as $$
declare
  stamp text := floor(extract(epoch from clock_timestamp()))::bigint::text;
  signature text;
begin
  if force_check or exists(select 1 from bolao_private.push_queue where due_at<=now()) then
    select encode(extensions.hmac(stamp, dispatch_token, 'sha256'),'hex') into signature
      from bolao_private.push_settings;
    perform net.http_post(
      url := 'https://rkdrnapwpervkbdygooz.supabase.co/functions/v1/bolao-push',
      headers := jsonb_build_object('Content-Type','application/json','x-bolao-timestamp',stamp,'x-bolao-signature',signature),
      body := '{"op":"deliver"}'::jsonb, timeout_milliseconds := 25000
    );
  end if;
exception when others then
  raise warning 'Não foi possível iniciar a entrega dos avisos do Bolão (%).', sqlstate;
end;
$$;
revoke execute on function bolao_private.kick_push(boolean) from public,anon,authenticated;

create or replace function bolao_private.kick_push() returns void
language sql security definer set search_path='' as $$
  select bolao_private.kick_push(false)
$$;
