create extension if not exists pg_net;
create extension if not exists pg_cron;
revoke all on net.http_request_queue, net._http_response from public, anon, authenticated;

create table bolao_private.push_settings (
  singleton boolean primary key default true check (singleton),
  dispatch_token text not null default (gen_random_uuid()::text || gen_random_uuid()::text),
  vapid_public text,
  vapid_private text
);
insert into bolao_private.push_settings default values;

create table bolao_private.push_devices (
  endpoint text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  p256dh text not null,
  auth_secret text not null
);
create index push_devices_user on bolao_private.push_devices(user_id);

create table bolao_private.push_queue (
  game_id uuid references public.pool_games(id) on delete cascade,
  endpoint text references bolao_private.push_devices(endpoint) on delete cascade,
  created_at timestamptz not null default now(),
  due_at timestamptz not null default now(),
  attempts int not null default 0,
  primary key (game_id, endpoint)
);
create index push_queue_due on bolao_private.push_queue(due_at);
alter table bolao_private.push_settings enable row level security;
alter table bolao_private.push_devices enable row level security;
alter table bolao_private.push_queue enable row level security;
revoke all on bolao_private.push_settings,bolao_private.push_devices,bolao_private.push_queue from public,anon,authenticated;

create function bolao_private.kick_push() returns void
language plpgsql security definer set search_path='' as $$
begin
  if exists(select 1 from bolao_private.push_queue where due_at<=now()) then
    perform net.http_post(
      url := 'https://rkdrnapwpervkbdygooz.supabase.co/functions/v1/bolao-push',
      headers := jsonb_build_object('Content-Type','application/json','x-bolao-dispatch',
        (select dispatch_token from bolao_private.push_settings)),
      body := '{"op":"deliver"}'::jsonb, timeout_milliseconds := 25000
    );
  end if;
exception when others then
  -- The committed queue can still be retried; never undo a recorded game for a push failure.
  raise warning 'Não foi possível iniciar a entrega dos avisos do Bolão (%).', sqlstate;
end;
$$;
create function bolao_private.queue_game_push() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  insert into bolao_private.push_queue(game_id,endpoint)
  select new.id,d.endpoint
  from public.pool_members m join bolao_private.push_devices d using (user_id)
  where m.pool_id=new.pool_id
  on conflict do nothing;
  if found then perform bolao_private.kick_push(); end if;
  return new;
end;
$$;
revoke execute on function bolao_private.kick_push(),bolao_private.queue_game_push() from public,anon,authenticated;
create trigger queue_bolao_game_push after insert on public.pool_games
for each row execute function bolao_private.queue_game_push();

-- Only the Edge Function uses these service-role RPCs. User identity is verified by Auth there.
create function public.bolao_push_device(op text, owner_id uuid, address text, key_p256dh text default null, key_auth text default null) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  if op='subscribe' then
    if not exists(select 1 from auth.users u where u.id=owner_id and u.email_confirmed_at is not null)
      or length(address) > 2048
      or address !~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|([a-z0-9-]+\.)?push\.apple\.com)/[^[:space:]]+$'
      or coalesce(key_p256dh,'') !~ '^[A-Za-z0-9_-]{87}$'
      or coalesce(key_auth,'') !~ '^[A-Za-z0-9_-]{22}$'
    then return false; end if;
    insert into bolao_private.push_devices as d(endpoint,user_id,p256dh,auth_secret)
    values(address,owner_id,key_p256dh,key_auth)
    on conflict (endpoint) do update set p256dh=excluded.p256dh,auth_secret=excluded.auth_secret
      where d.user_id=excluded.user_id;
    return found;
  elsif op='unsubscribe' then
    delete from bolao_private.push_devices d where d.endpoint=address and d.user_id=owner_id;
    return true;
  elsif op='status' then
    return exists(select 1 from bolao_private.push_devices d where d.endpoint=address and d.user_id=owner_id);
  end if;
  return false;
end;
$$;

create function public.bolao_push_settings(new_public text default null, new_private text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
  if new_public is not null and new_private is not null then
    update bolao_private.push_settings set vapid_public=new_public, vapid_private=new_private where vapid_public is null;
  end if;
  return (select jsonb_build_object('publicKey',vapid_public,'privateKey',vapid_private,'dispatch',dispatch_token)
          from bolao_private.push_settings);
end;
$$;

create function public.bolao_push_claim() returns table(game_id uuid,endpoint text,p256dh text,auth_secret text,attempts int)
language plpgsql security definer set search_path='' as $$
begin
  delete from bolao_private.push_queue q where q.created_at < now()-interval '24 hours' or (q.attempts>=6 and q.due_at<=now());
  delete from bolao_private.push_queue q using public.pool_games g, bolao_private.push_devices d
    where g.id=q.game_id and d.endpoint=q.endpoint
    and not exists(select 1 from public.pool_members m where m.pool_id=g.pool_id and m.user_id=d.user_id);
  return query
  with batch as (
    select q.game_id,q.endpoint from bolao_private.push_queue q
    where q.due_at<=now() and q.attempts<6
    order by q.due_at limit 40 for update skip locked
  ), claimed as (
    update bolao_private.push_queue q
      set attempts=q.attempts+1, due_at=now()+make_interval(mins=>power(2,q.attempts)::int)
      from batch b where q.game_id=b.game_id and q.endpoint=b.endpoint
      returning q.*
  )
  select c.game_id,c.endpoint,d.p256dh,d.auth_secret,c.attempts
  from claimed c join bolao_private.push_devices d on d.endpoint=c.endpoint;
end;
$$;

create function public.bolao_push_complete(game uuid, address text, outcome text) returns void
language plpgsql security definer set search_path='' as $$
begin
  if outcome='expired' then
    delete from bolao_private.push_devices d where d.endpoint=address;
  elsif outcome='done' then
    delete from bolao_private.push_queue q where q.game_id=game and q.endpoint=address;
  end if;
end;
$$;
revoke execute on function public.bolao_push_device(text,uuid,text,text,text),public.bolao_push_settings(text,text),
 public.bolao_push_claim(),public.bolao_push_complete(uuid,text,text) from public,anon,authenticated;
grant execute on function public.bolao_push_device(text,uuid,text,text,text),public.bolao_push_settings(text,text),
 public.bolao_push_claim(),public.bolao_push_complete(uuid,text,text) to service_role;

select cron.schedule('bolao-retry-game-notifications','* * * * *','select bolao_private.kick_push()');
