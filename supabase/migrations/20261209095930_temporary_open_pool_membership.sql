create or replace function bolao_private.join_pool(target uuid, invite uuid, display_name text)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  requester uuid := (select auth.uid());
begin
  -- The invite parameter is retained for compatibility and can be enabled again.
  if requester is null or not exists (
    select 1 from auth.users as u
    where u.id = requester and u.email_confirmed_at is not null
  ) then
    raise exception 'Confirme seu e-mail e entre para participar do bolão.' using errcode = '42501';
  end if;

  if not exists (select 1 from public.pools as p where p.id = target) then
    raise exception 'Bolão não encontrado.';
  end if;

  insert into public.pool_members(pool_id, user_id, name)
    values(target, requester, pg_catalog.btrim(display_name))
    on conflict (pool_id, user_id) do nothing;
end;
$function$;
