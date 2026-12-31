begin;

create or replace function public.next_free_invoice_number(p_business_type text)
returns integer
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_next integer;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;

  with used as (
    select distinct (substring(upper(trim(coalesce(nullif(h.invoice_number,''), h.invoice_data->>'invoiceNumber'))) from '^INV-(\d+)$'))::int as n
    from public.invoice_history h
    where h.business_type = p_business_type
  )
  select min(s.n) into v_next
  from generate_series(1, coalesce((select max(n) from used),0)+1) s(n)
  where not exists (select 1 from used u where u.n = s.n);

  return coalesce(v_next, 1);
end;
$$;

revoke all on function public.next_free_invoice_number(text) from public, anon;
grant execute on function public.next_free_invoice_number(text) to authenticated;
notify pgrst, 'reload schema';

commit;
