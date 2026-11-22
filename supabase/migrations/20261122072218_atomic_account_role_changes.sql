CREATE OR REPLACE FUNCTION public.update_account_role(
  _target_user_id uuid,
  _requested_role public.app_role
)
RETURNS public.app_role
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  _actor_id uuid := auth.uid();
  _target_exists boolean;
  _target_is_admin boolean;
  _target_is_active boolean;
  _admin_count bigint;
BEGIN
  IF _actor_id IS NULL THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  PERFORM pg_advisory_xact_lock(
    hashtext('public.user_roles'),
    hashtext('admin-role-change')
  );

  IF NOT public.has_role(_actor_id, 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'Not authorized: Administrator access required';
  END IF;

  IF _target_user_id IS NULL OR _requested_role IS NULL THEN
    RAISE EXCEPTION 'Target account and requested role are required';
  END IF;

  IF _actor_id = _target_user_id THEN
    RAISE EXCEPTION 'You cannot change your own role';
  END IF;

  SELECT
    EXISTS (
      SELECT 1
      FROM public.user_roles
      WHERE user_id = _target_user_id
    ),
    EXISTS (
      SELECT 1
      FROM public.user_roles
      WHERE user_id = _target_user_id
        AND role = 'admin'::public.app_role
    ),
    EXISTS (
      SELECT 1
      FROM public.profiles
      WHERE id = _target_user_id
        AND account_status = 'active'
    )
  INTO _target_exists, _target_is_admin, _target_is_active;

  IF NOT _target_exists THEN
    RAISE EXCEPTION 'Account has no assignable role';
  END IF;

  IF _target_is_admin
    AND _target_is_active
    AND _requested_role = 'staff'::public.app_role THEN
    SELECT count(*)
    INTO _admin_count
    FROM public.user_roles
    JOIN public.profiles ON public.profiles.id = public.user_roles.user_id
    WHERE public.user_roles.role = 'admin'::public.app_role
      AND public.profiles.account_status = 'active';

    IF _admin_count <= 1 THEN
      RAISE EXCEPTION 'Cannot remove the last Admin account';
    END IF;
  END IF;

  DELETE FROM public.user_roles
  WHERE user_id = _target_user_id;

  INSERT INTO public.user_roles (user_id, role)
  VALUES (_target_user_id, _requested_role);

  RETURN _requested_role;
END;
$$;

REVOKE ALL ON FUNCTION public.update_account_role(uuid, public.app_role) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_account_role(uuid, public.app_role) TO authenticated;
