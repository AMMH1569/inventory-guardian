-- A singleton row is a durable, database-enforced claim for first-run setup.
-- Keep pending/failed claims: retries must not create another Admin pair;
-- recovery is an explicit operator action after inspecting Auth users and roles.
CREATE TABLE public.admin_bootstrap_state (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  status text NOT NULL CHECK (status IN ('pending', 'completed', 'failed')),
  created_user_ids uuid[] NOT NULL DEFAULT '{}'::uuid[],
  claimed_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  failure_reason text
);

ALTER TABLE public.admin_bootstrap_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.admin_bootstrap_state FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.admin_bootstrap_state TO service_role;

-- Keep the existing user_roles RLS policies; limit access using table grants.
REVOKE ALL PRIVILEGES ON TABLE public.user_roles FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.user_roles TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.user_roles TO service_role;
