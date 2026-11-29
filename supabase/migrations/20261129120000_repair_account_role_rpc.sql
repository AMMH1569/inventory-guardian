drop function if exists public.update_account_role(uuid, public.app_role);

create function public.update_account_role(
  _target_user_id uuid,
  _requested_role public.app_role
)
returns public.app_role
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  _actor_id uuid := auth.uid();
  _target_exists boolean;
  _target_is_admin boolean;
  _target_is_active boolean;
  _admin_count bigint;
begin
  if _actor_id is null then
    raise exception 'Not authorized';
  end if;

  perform pg_advisory_xact_lock(
    hashtext('public.user_roles'),
    hashtext('admin-role-change')
  );

  if not public.has_role(_actor_id, 'admin'::public.app_role) then
    raise exception 'Not authorized: Administrator access required';
  end if;

  if _target_user_id is null or _requested_role is null then
    raise exception 'Target account and requested role are required';
  end if;

  if _actor_id = _target_user_id then
    raise exception 'You cannot change your own role';
  end if;

  select
    exists (
      select 1
      from public.user_roles
      where user_id = _target_user_id
    ),
    exists (
      select 1
      from public.user_roles
      where user_id = _target_user_id
        and role = 'admin'::public.app_role
    ),
    exists (
      select 1
      from public.profiles
      where id = _target_user_id
        and account_status = 'active'
    )
  into _target_exists, _target_is_admin, _target_is_active;

  if not _target_exists then
    raise exception 'Account has no assignable role';
  end if;

  if _target_is_admin
    and _target_is_active
    and _requested_role = 'staff'::public.app_role then
    select count(*)
    into _admin_count
    from public.user_roles
    join public.profiles on public.profiles.id = public.user_roles.user_id
    where public.user_roles.role = 'admin'::public.app_role
      and public.profiles.account_status = 'active';

    if _admin_count <= 1 then
      raise exception 'Cannot remove the last Admin account';
    end if;
  end if;

  delete from public.user_roles
  where user_id = _target_user_id;

  insert into public.user_roles (user_id, role)
  values (_target_user_id, _requested_role);

  return _requested_role;
end;
$$;

revoke all on function public.update_account_role(uuid, public.app_role) from public, anon;
grant execute on function public.update_account_role(uuid, public.app_role) to authenticated;

notify pgrst, 'reload schema';
