-- Preserve existing role rows while preventing future implicit Admin grants.
ALTER TABLE public.user_roles
  ALTER COLUMN role DROP DEFAULT;

-- New Auth users receive a profile only. Roles are assigned explicitly by
-- an authorized server-side account creation flow.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name)
  VALUES (
    NEW.id,
    COALESCE(NEW.email, ''),
    COALESCE(NEW.raw_user_meta_data->>'full_name', '')
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

-- Authenticated users may read roles as allowed by RLS, but only the
-- server-side service role may create, change, or remove role assignments.
REVOKE INSERT, UPDATE, DELETE ON public.user_roles FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.user_roles TO authenticated;
GRANT ALL ON public.user_roles TO service_role;
