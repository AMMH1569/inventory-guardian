alter table public.products
  add column if not exists unit text not null default 'pcs';

alter table public.products
  drop constraint if exists products_unit_check;
alter table public.products
  add constraint products_unit_check
  check (unit in ('kg', 'pcs', 'box', 'bottle', 'item', 'unit'));

alter table public.stock_movements
  add column if not exists unit text;

update public.stock_movements movement
set unit = product.unit
from public.products product
where movement.product_id = product.id
  and movement.unit is null;

update public.stock_movements
set unit = 'pcs'
where unit is null;

alter table public.stock_movements
  alter column unit set default 'pcs',
  alter column unit set not null;

alter table public.stock_movements
  drop constraint if exists stock_movements_unit_check;
alter table public.stock_movements
  add constraint stock_movements_unit_check
  check (unit in ('kg', 'pcs', 'box', 'bottle', 'item', 'unit'));

create or replace function public.stamp_stock_movement_unit()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if tg_op = 'UPDATE' and new.product_id is not distinct from old.product_id then
    new.unit := old.unit;
    return new;
  end if;

  select product.unit
  into new.unit
  from public.products product
  where product.id = new.product_id;

  if new.unit is null then
    raise exception 'Could not find a unit for stock movement product %', new.product_id;
  end if;

  return new;
end;
$$;

drop trigger if exists stock_movement_unit_snapshot on public.stock_movements;
create trigger stock_movement_unit_snapshot
before insert or update on public.stock_movements
for each row execute function public.stamp_stock_movement_unit();

revoke all on function public.stamp_stock_movement_unit() from public, anon, authenticated;

notify pgrst, 'reload schema';
