
create policy "product delete" on public.products for delete to authenticated
  using (public.has_role(auth.uid(), 'admin'));
create policy "cat delete" on public.categories for delete to authenticated
  using (public.has_role(auth.uid(), 'admin'));
create policy "brand delete" on public.brands for delete to authenticated
  using (public.has_role(auth.uid(), 'admin'));

grant delete on public.products to authenticated;
grant delete on public.categories to authenticated;
grant delete on public.brands to authenticated;

create or replace function public.prevent_product_delete_with_history()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (select 1 from public.stock_movements m where m.product_id = old.id) then
    raise exception 'This product has stock records. Archive it instead of deleting.';
  end if;
  return old;
end; $$;

revoke all on function public.prevent_product_delete_with_history() from public, anon, authenticated;

drop trigger if exists t_product_delete_guard on public.products;
create trigger t_product_delete_guard before delete on public.products
  for each row execute function public.prevent_product_delete_with_history();
