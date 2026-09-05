
revoke all on function public.recalc_product_stock(uuid) from public, anon, authenticated;
revoke all on function public.stock_movements_after_change() from public, anon, authenticated;
revoke all on function public.handle_new_user() from public, anon, authenticated;
revoke all on function public.set_updated_at() from public, anon, authenticated;
revoke all on function public.has_role(uuid, public.app_role) from public, anon;
grant execute on function public.has_role(uuid, public.app_role) to authenticated, service_role;
revoke all on function public.record_stock_movement(text,uuid,integer,text,numeric,numeric,text,text,numeric,text,text,text,uuid,text,text,date,boolean) from public, anon;
grant execute on function public.record_stock_movement(text,uuid,integer,text,numeric,numeric,text,text,numeric,text,text,text,uuid,text,text,date,boolean) to authenticated, service_role;
