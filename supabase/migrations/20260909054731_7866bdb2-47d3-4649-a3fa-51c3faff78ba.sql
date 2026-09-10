-- Make the intended fail-closed behaviour explicit at the privilege level too.
revoke all on public.backups from anon, authenticated;
grant select on public.backups to authenticated;
grant all on public.backups to service_role;

revoke all on public.restore_events from anon, authenticated;
grant select on public.restore_events to authenticated;
grant all on public.restore_events to service_role;

revoke all on public.invoice_deductions from anon, authenticated;
grant select on public.invoice_deductions to authenticated;
grant all on public.invoice_deductions to service_role;

revoke all on public.shops from anon, authenticated;
grant select, insert, update on public.shops to authenticated;
grant all on public.shops to service_role;

revoke all on public.stock_movements from anon, authenticated;
grant select, insert, update on public.stock_movements to authenticated;
grant all on public.stock_movements to service_role;

revoke all on public.system_settings from anon, authenticated;
grant select, insert, update on public.system_settings to authenticated;
grant all on public.system_settings to service_role;