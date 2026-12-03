alter table public.products
  alter column unit set default 'kg';

notify pgrst, 'reload schema';
