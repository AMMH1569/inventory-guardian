alter table public.profiles
  add column if not exists staff_code text;

alter table public.profiles
  drop constraint if exists profiles_staff_code_format;
alter table public.profiles
  add constraint profiles_staff_code_format
  check (
    staff_code is null
    or staff_code ~ '^[A-Z0-9][A-Z0-9_-]{1,11}$'
  );

create unique index if not exists profiles_staff_code_unique
  on public.profiles (upper(staff_code))
  where staff_code is not null;

alter table public.stock_movements
  add column if not exists created_by_code text;

create or replace function public.stamp_stock_movement_staff_code()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  _actor_id uuid;
begin
  if tg_op = 'UPDATE' then
    new.created_by_code := old.created_by_code;
    return new;
  end if;

  _actor_id := auth.uid();
  if _actor_id is null and new.created_by_code is not null then
    return new;
  end if;
  _actor_id := coalesce(_actor_id, new.created_by);
  if _actor_id is not null then
    select p.staff_code
    into new.created_by_code
    from public.profiles p
    where p.id = _actor_id;
  end if;

  if auth.uid() is not null and nullif(btrim(new.created_by_code), '') is null then
    raise exception 'Ask an administrator to assign your staff code before recording stock';
  end if;

  return new;
end;
$$;

drop trigger if exists stock_movement_staff_code_snapshot on public.stock_movements;
create trigger stock_movement_staff_code_snapshot
before insert or update on public.stock_movements
for each row execute function public.stamp_stock_movement_staff_code();

revoke all on function public.stamp_stock_movement_staff_code() from public, anon, authenticated;

notify pgrst, 'reload schema';
