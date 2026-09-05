
-- ROLES
create type public.app_role as enum ('admin','staff');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  full_name text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
grant select, insert, update on public.profiles to authenticated;
grant all on public.profiles to service_role;
alter table public.profiles enable row level security;
create policy "profiles readable by authenticated" on public.profiles for select to authenticated using (true);
create policy "own profile update" on public.profiles for update to authenticated using (auth.uid() = id) with check (auth.uid() = id);
create policy "own profile insert" on public.profiles for insert to authenticated with check (auth.uid() = id);

create table public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  role public.app_role not null default 'admin',
  created_at timestamptz not null default now(),
  unique (user_id, role)
);
grant select on public.user_roles to authenticated;
grant all on public.user_roles to service_role;
alter table public.user_roles enable row level security;
create policy "roles readable by authenticated" on public.user_roles for select to authenticated using (true);

create or replace function public.has_role(_user_id uuid, _role public.app_role)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = _user_id and role = _role)
$$;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, coalesce(new.email,''), coalesce(new.raw_user_meta_data->>'full_name',''))
  on conflict (id) do nothing;
  insert into public.user_roles (user_id, role) values (new.id, 'admin') on conflict do nothing;
  return new;
end; $$;
create trigger on_auth_user_created after insert on auth.users
for each row execute function public.handle_new_user();

create or replace function public.set_updated_at()
returns trigger language plpgsql set search_path = public as $$
begin new.updated_at = now(); return new; end; $$;

-- REFERENCE TABLES
create table public.categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  description text,
  archived_at timestamptz,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.brands (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  description text,
  archived_at timestamptz,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.shops (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  contact text,
  address text,
  note text,
  archived_at timestamptz,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.products (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  sku text not null unique,
  category_id uuid references public.categories(id) on delete set null,
  brand_id uuid references public.brands(id) on delete set null,
  image_url text,
  current_stock integer not null default 0,
  min_stock integer not null default 0 check (min_stock >= 0),
  cost_amount numeric(14,2),
  cost_currency text,
  note text,
  status text not null default 'active' check (status in ('active','inactive')),
  archived_at timestamptz,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index products_category_idx on public.products(category_id);
create index products_brand_idx on public.products(brand_id);
create index products_archived_idx on public.products(archived_at);

create table public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  direction text not null check (direction in ('IN','OUT')),
  product_id uuid not null references public.products(id) on delete restrict,
  quantity integer not null check (quantity > 0),
  currency text not null default 'USD' check (currency in ('USD','SGD','THB','VND','KRW','MMK')),
  unit_price numeric(14,2),
  amount numeric(14,2),
  carry_fee numeric(14,2) not null default 0,
  carry_fee_currency text,
  carry_fee_note text,
  order_fee numeric(14,2) not null default 0,
  order_fee_currency text,
  order_fee_note text,
  supplier text,
  shop_id uuid references public.shops(id) on delete set null,
  payment_status text check (payment_status in ('PAID','UNPAID')),
  note text,
  movement_date date not null default current_date,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by uuid references auth.users(id)
);
create index sm_product_idx on public.stock_movements(product_id);
create index sm_shop_idx on public.stock_movements(shop_id);
create index sm_date_idx on public.stock_movements(movement_date desc);
create index sm_direction_idx on public.stock_movements(direction);
create index sm_deleted_idx on public.stock_movements(deleted_at);

-- stock recalculation keeps products.current_stock derived from movements
create or replace function public.recalc_product_stock(_product_id uuid)
returns void language sql security definer set search_path = public as $$
  update public.products p set current_stock = coalesce((
    select sum(case when m.direction = 'IN' then m.quantity else -m.quantity end)
    from public.stock_movements m
    where m.product_id = p.id and m.deleted_at is null
  ),0), updated_at = now()
  where p.id = _product_id;
$$;

create or replace function public.stock_movements_after_change()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (tg_op = 'DELETE') then
    perform public.recalc_product_stock(old.product_id);
    return old;
  end if;
  perform public.recalc_product_stock(new.product_id);
  if (tg_op = 'UPDATE' and old.product_id <> new.product_id) then
    perform public.recalc_product_stock(old.product_id);
  end if;
  return new;
end; $$;
create trigger stock_movements_recalc
after insert or update or delete on public.stock_movements
for each row execute function public.stock_movements_after_change();

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references auth.users(id),
  actor_email text,
  action text not null,
  entity text not null,
  entity_id uuid,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index audit_created_idx on public.audit_logs(created_at desc);

create table public.backups (
  id uuid primary key default gen_random_uuid(),
  backup_type text not null default 'manual' check (backup_type in ('manual','automatic','pre-restore')),
  status text not null default 'success' check (status in ('success','failed','running')),
  version text not null default '1.0.0',
  record_counts jsonb not null default '{}'::jsonb,
  total_records integer not null default 0,
  snapshot jsonb,
  size_bytes integer not null default 0,
  error_message text,
  created_by uuid references auth.users(id),
  created_by_email text,
  created_at timestamptz not null default now()
);
create index backups_created_idx on public.backups(created_at desc);

create table public.restore_events (
  id uuid primary key default gen_random_uuid(),
  backup_id uuid references public.backups(id) on delete set null,
  mode text not null default 'staging' check (mode in ('staging','full')),
  status text not null default 'success',
  summary jsonb not null default '{}'::jsonb,
  performed_by uuid references auth.users(id),
  performed_by_email text,
  created_at timestamptz not null default now()
);

create table public.system_settings (
  key text primary key,
  value jsonb not null,
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);

-- GRANTS
grant select, insert, update on public.categories to authenticated;
grant select, insert, update on public.brands to authenticated;
grant select, insert, update on public.shops to authenticated;
grant select, insert, update on public.products to authenticated;
grant select, insert, update on public.stock_movements to authenticated;
grant select, insert on public.audit_logs to authenticated;
grant select on public.backups to authenticated;
grant select on public.restore_events to authenticated;
grant select, insert, update on public.system_settings to authenticated;
grant all on public.categories, public.brands, public.shops, public.products,
  public.stock_movements, public.audit_logs, public.backups,
  public.restore_events, public.system_settings to service_role;

alter table public.categories enable row level security;
alter table public.brands enable row level security;
alter table public.shops enable row level security;
alter table public.products enable row level security;
alter table public.stock_movements enable row level security;
alter table public.audit_logs enable row level security;
alter table public.backups enable row level security;
alter table public.restore_events enable row level security;
alter table public.system_settings enable row level security;

create policy "cat read" on public.categories for select to authenticated using (true);
create policy "cat write" on public.categories for insert to authenticated with check (public.has_role(auth.uid(),'admin'));
create policy "cat update" on public.categories for update to authenticated using (public.has_role(auth.uid(),'admin')) with check (public.has_role(auth.uid(),'admin'));

create policy "brand read" on public.brands for select to authenticated using (true);
create policy "brand write" on public.brands for insert to authenticated with check (public.has_role(auth.uid(),'admin'));
create policy "brand update" on public.brands for update to authenticated using (public.has_role(auth.uid(),'admin')) with check (public.has_role(auth.uid(),'admin'));

create policy "shop read" on public.shops for select to authenticated using (true);
create policy "shop write" on public.shops for insert to authenticated with check (public.has_role(auth.uid(),'admin'));
create policy "shop update" on public.shops for update to authenticated using (public.has_role(auth.uid(),'admin')) with check (public.has_role(auth.uid(),'admin'));

create policy "product read" on public.products for select to authenticated using (true);
create policy "product write" on public.products for insert to authenticated with check (public.has_role(auth.uid(),'admin'));
create policy "product update" on public.products for update to authenticated using (public.has_role(auth.uid(),'admin')) with check (public.has_role(auth.uid(),'admin'));

create policy "movement read" on public.stock_movements for select to authenticated using (true);
create policy "movement write" on public.stock_movements for insert to authenticated with check (public.has_role(auth.uid(),'admin') and created_by = auth.uid());
create policy "movement update" on public.stock_movements for update to authenticated using (public.has_role(auth.uid(),'admin')) with check (public.has_role(auth.uid(),'admin'));

create policy "audit read" on public.audit_logs for select to authenticated using (true);
create policy "audit append" on public.audit_logs for insert to authenticated with check (actor_id = auth.uid());

create policy "backups read" on public.backups for select to authenticated using (true);
create policy "restore read" on public.restore_events for select to authenticated using (true);

create policy "settings read" on public.system_settings for select to authenticated using (true);
create policy "settings write" on public.system_settings for insert to authenticated with check (public.has_role(auth.uid(),'admin'));
create policy "settings update" on public.system_settings for update to authenticated using (public.has_role(auth.uid(),'admin')) with check (public.has_role(auth.uid(),'admin'));

create trigger t_cat_upd before update on public.categories for each row execute function public.set_updated_at();
create trigger t_brand_upd before update on public.brands for each row execute function public.set_updated_at();
create trigger t_shop_upd before update on public.shops for each row execute function public.set_updated_at();
create trigger t_prod_upd before update on public.products for each row execute function public.set_updated_at();
create trigger t_mov_upd before update on public.stock_movements for each row execute function public.set_updated_at();

-- transactional stock operations
create or replace function public.record_stock_movement(
  _direction text,
  _product_id uuid,
  _quantity integer,
  _currency text,
  _unit_price numeric,
  _carry_fee numeric,
  _carry_fee_currency text,
  _carry_fee_note text,
  _order_fee numeric,
  _order_fee_currency text,
  _order_fee_note text,
  _supplier text,
  _shop_id uuid,
  _payment_status text,
  _note text,
  _movement_date date,
  _allow_negative boolean default false
) returns public.stock_movements
language plpgsql security definer set search_path = public as $$
declare
  _uid uuid := auth.uid();
  _email text;
  _stock integer;
  _row public.stock_movements;
begin
  if _uid is null or not public.has_role(_uid,'admin') then
    raise exception 'Not authorized';
  end if;
  if _quantity is null or _quantity <= 0 then
    raise exception 'Quantity must be greater than zero';
  end if;
  select email into _email from public.profiles where id = _uid;
  select current_stock into _stock from public.products where id = _product_id for update;
  if _stock is null then raise exception 'Product not found'; end if;
  if _direction = 'OUT' and not _allow_negative and _stock < _quantity then
    raise exception 'Insufficient stock: % available', _stock;
  end if;

  insert into public.stock_movements (
    direction, product_id, quantity, currency, unit_price, amount,
    carry_fee, carry_fee_currency, carry_fee_note,
    order_fee, order_fee_currency, order_fee_note,
    supplier, shop_id, payment_status, note, movement_date, created_by
  ) values (
    _direction, _product_id, _quantity, coalesce(_currency,'USD'), _unit_price,
    coalesce(_unit_price,0) * _quantity,
    coalesce(_carry_fee,0), _carry_fee_currency, _carry_fee_note,
    coalesce(_order_fee,0), _order_fee_currency, _order_fee_note,
    _supplier, _shop_id, _payment_status, _note, coalesce(_movement_date, current_date), _uid
  ) returning * into _row;

  insert into public.audit_logs (actor_id, actor_email, action, entity, entity_id, details)
  values (_uid, _email, case when _direction = 'IN' then 'STOCK_IN' else 'STOCK_OUT' end,
          'stock_movements', _row.id,
          jsonb_build_object('product_id', _product_id, 'quantity', _quantity, 'shop_id', _shop_id, 'payment_status', _payment_status));
  return _row;
end; $$;
revoke all on function public.record_stock_movement(text,uuid,integer,text,numeric,numeric,text,text,numeric,text,text,text,uuid,text,text,date,boolean) from public;
grant execute on function public.record_stock_movement(text,uuid,integer,text,numeric,numeric,text,text,numeric,text,text,text,uuid,text,text,date,boolean) to authenticated, service_role;

insert into public.system_settings (key, value) values
  ('backup', '{"auto_enabled": true, "schedule": "daily 02:00 UTC", "retention_count": 30}'::jsonb),
  ('company', '{"name": "Inventory HQ", "base_currency": "USD"}'::jsonb);
