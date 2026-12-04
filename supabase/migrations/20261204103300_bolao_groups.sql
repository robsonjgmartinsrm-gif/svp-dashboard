create schema bolao_private;
revoke all on schema bolao_private from public;
grant usage on schema bolao_private to authenticated;

create table bolao_private.admin_emails (
  email text primary key check (email = lower(email))
);

create table public.pools (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (char_length(trim(name)) between 2 and 80),
  created_at timestamptz not null default now()
);
create table bolao_private.invites (
  pool_id uuid primary key references public.pools on delete cascade,
  code uuid not null unique default gen_random_uuid()
);
create table public.pool_members (
  pool_id uuid references public.pools on delete cascade,
  user_id uuid references auth.users on delete cascade,
  name text not null check (char_length(trim(name)) between 2 and 60),
  joined_on date not null default (now() at time zone 'America/Sao_Paulo')::date,
  primary key (pool_id,user_id)
);
create table public.pool_weeks (
  pool_id uuid references public.pools on delete cascade,
  week date check (extract(isodow from week)=1),
  fee_cents integer not null check (fee_cents between 1 and 9999900),
  primary key(pool_id,week)
);
create table public.pool_payments (
  pool_id uuid,
  user_id uuid,
  week date check (extract(isodow from week)=1),
  paid boolean not null,
  primary key (pool_id,user_id,week),
  foreign key (pool_id,user_id) references public.pool_members on delete cascade
);
create function bolao_private.valid_numbers(numbers smallint[]) returns boolean
language sql immutable set search_path='' as $$
  select cardinality(numbers) between 15 and 20
    and (select count(distinct number) from unnest(numbers) as number
         where number between 1 and 25) = cardinality(numbers)
$$;
create table public.pool_games (
  id uuid primary key default gen_random_uuid(),
  pool_id uuid not null references public.pools on delete cascade,
  date date not null,
  contest integer not null check (contest > 0),
  numbers smallint[] not null check (bolao_private.valid_numbers(numbers)),
  unique(pool_id,date,contest,numbers)
);
create index pool_games_week on public.pool_games(pool_id,date);
create index pool_payments_week on public.pool_payments(pool_id,week);

create function bolao_private.is_admin() returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from auth.users
    where id=(select auth.uid())
      and lower(email) in (select a.email from bolao_private.admin_emails a)
      and email_confirmed_at is not null)
$$;
create function bolao_private.is_member(target uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.pool_members
    where pool_id=target and user_id=(select auth.uid()))
$$;
create function bolao_private.create_pool(pool_name text) returns uuid
language plpgsql security definer set search_path='' as $$
declare pool uuid;
begin
  if not bolao_private.is_admin() then raise exception 'Somente o administrador pode criar bolões.'; end if;
  insert into public.pools(name) values (trim(pool_name)) returning id into pool;
  insert into bolao_private.invites(pool_id) values(pool);
  return pool;
end $$;
create function bolao_private.join_pool(target uuid, invite uuid, display_name text) returns void
language plpgsql security definer set search_path='' as $$
begin
  if (select auth.uid()) is null or not exists(
    select 1 from bolao_private.invites where pool_id=target and code=invite
  ) then raise exception 'Código de convite inválido para este bolão.'; end if;
  insert into public.pool_members(pool_id,user_id,name)
    values(target,(select auth.uid()),trim(display_name))
    on conflict (pool_id,user_id) do nothing;
end $$;
create function bolao_private.invite_for(target uuid) returns uuid
language plpgsql stable security definer set search_path='' as $$
begin
  if not bolao_private.is_admin() then raise exception 'Somente o administrador pode consultar convites.'; end if;
  return (select code from bolao_private.invites where pool_id=target);
end $$;
create function public.bolao_is_admin() returns boolean language sql stable set search_path='' as $$
  select bolao_private.is_admin()
$$;
create function public.bolao_create(pool_name text) returns uuid language sql set search_path='' as $$
  select bolao_private.create_pool(pool_name)
$$;
create function public.bolao_join(target uuid, invite uuid, display_name text) returns void language sql set search_path='' as $$
  select bolao_private.join_pool(target,invite,display_name)
$$;
create function public.bolao_invite(target uuid) returns uuid language sql stable set search_path='' as $$
  select bolao_private.invite_for(target)
$$;

revoke execute on all functions in schema bolao_private from public, anon, authenticated;
grant execute on all functions in schema bolao_private to authenticated;
revoke execute on function public.bolao_is_admin(),public.bolao_create(text),
  public.bolao_join(uuid,uuid,text),public.bolao_invite(uuid) from public,anon,authenticated;
grant execute on function public.bolao_is_admin(),public.bolao_create(text),
  public.bolao_join(uuid,uuid,text),public.bolao_invite(uuid) to authenticated;
revoke all on public.pools, public.pool_members, public.pool_weeks, public.pool_payments, public.pool_games from anon,authenticated;
grant select on public.pools, public.pool_members, public.pool_weeks, public.pool_payments, public.pool_games to authenticated;
grant insert,update on public.pool_weeks,public.pool_payments to authenticated;
grant insert on public.pool_games to authenticated;
alter table public.pools enable row level security;
alter table public.pool_members enable row level security;
alter table public.pool_weeks enable row level security;
alter table public.pool_payments enable row level security;
alter table public.pool_games enable row level security;
create policy pool_directory on public.pools for select to authenticated using (true);
create policy member_read on public.pool_members for select to authenticated
 using ((select bolao_private.is_admin()) or bolao_private.is_member(pool_id));
create policy week_read on public.pool_weeks for select to authenticated
 using ((select bolao_private.is_admin()) or bolao_private.is_member(pool_id));
create policy payment_read on public.pool_payments for select to authenticated
 using ((select bolao_private.is_admin()) or user_id=(select auth.uid()));
create policy game_read on public.pool_games for select to authenticated
 using ((select bolao_private.is_admin()) or bolao_private.is_member(pool_id));
create policy week_admin on public.pool_weeks for all to authenticated
 using ((select bolao_private.is_admin())) with check ((select bolao_private.is_admin()));
create policy payment_admin on public.pool_payments for all to authenticated
 using ((select bolao_private.is_admin())) with check ((select bolao_private.is_admin()));
create policy game_admin on public.pool_games for insert to authenticated
 with check ((select bolao_private.is_admin()));
