import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { isAppRole } from "../src/lib/app-role.ts";
import { claimInitialBootstrap, runInitialBootstrap } from "../src/lib/bootstrap-state.ts";

const migration = await readFile(
  new URL("../supabase/migrations/20261122054800_atomic_admin_bootstrap.sql", import.meta.url),
  "utf8",
);
const originalRoleMigration = await readFile(
  new URL(
    "../supabase/migrations/20260906035514_d2f954d5-dac8-40aa-b35c-baf22bb9a86f.sql",
    import.meta.url,
  ),
  "utf8",
);
const priorSecurityMigration = await readFile(
  new URL(
    "../supabase/migrations/20261122052400_secure_account_role_assignment.sql",
    import.meta.url,
  ),
  "utf8",
);
const atomicRoleMigration = await readFile(
  new URL("../supabase/migrations/20261122072218_atomic_account_role_changes.sql", import.meta.url),
  "utf8",
);
const inventoryFunctions = await readFile(
  new URL("../src/lib/inventory.functions.ts", import.meta.url),
  "utf8",
);
const authRoute = await readFile(
  new URL("../src/routes/_authenticated/route.tsx", import.meta.url),
  "utf8",
);

function fakeClaimStore() {
  let state = null;
  return {
    get state() {
      return state;
    },
    insert: async () => {
      if (state) {
        return { data: null, error: { code: "23505", message: "duplicate claim" } };
      }
      state = { id: 1, status: "pending" };
      return { data: { id: 1 }, error: null };
    },
    read: async () => ({ data: state, error: null }),
    update: async (status, failureReason) => {
      assert.equal(state?.status, "pending");
      state = { ...state, status, failureReason: failureReason ?? null };
    },
  };
}

test("concurrent bootstrap requests allow only the unique-constraint winner", async () => {
  const store = fakeClaimStore();
  const attempts = await Promise.allSettled([
    claimInitialBootstrap(store.insert, store.read),
    claimInitialBootstrap(store.insert, store.read),
  ]);

  assert.equal(attempts.filter((attempt) => attempt.status === "fulfilled").length, 1);
  assert.equal(attempts.filter((attempt) => attempt.status === "rejected").length, 1);
  assert.equal(store.state.status, "pending");
});

test("a failed bootstrap remains claimed and does not remove a partially created account", async () => {
  const store = fakeClaimStore();
  const createdAccounts = [];
  await claimInitialBootstrap(store.insert, store.read);

  await assert.rejects(
    runInitialBootstrap(async () => {
      createdAccounts.push("first-admin");
      throw new Error("role assignment interrupted");
    }, store.update),
    /marked failed/,
  );
  assert.deepEqual(createdAccounts, ["first-admin"]);
  assert.equal(store.state.status, "failed");
  await assert.rejects(claimInitialBootstrap(store.insert, store.read), /status: failed/);
  assert.deepEqual(createdAccounts, ["first-admin"]);
});

test("an interrupted pending bootstrap cannot be claimed again", async () => {
  const store = fakeClaimStore();
  await claimInitialBootstrap(store.insert, store.read);

  await assert.rejects(claimInitialBootstrap(store.insert, store.read), /status: pending/);
  assert.equal(store.state.status, "pending");
});

test("the forward migration preserves existing role rows and existing RLS policy", async () => {
  for (const sql of [priorSecurityMigration, migration]) {
    assert.doesNotMatch(sql, /\b(?:INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s+public\.user_roles\b/i);
  }
  assert.match(migration, /id smallint PRIMARY KEY DEFAULT 1 CHECK \(id = 1\)/i);
  assert.match(migration, /status IN \('pending', 'completed', 'failed'\)/i);
  assert.match(
    originalRoleMigration,
    /create policy "roles readable by authenticated"[\s\S]*auth\.uid\(\) = user_id[\s\S]*public\.has_role\(auth\.uid\(\), 'admin'::app_role\)/i,
  );
});

test("role table grants allow authenticated reads only and service-role management", () => {
  assert.match(
    migration,
    /REVOKE ALL PRIVILEGES ON TABLE public\.user_roles FROM PUBLIC, anon, authenticated;/i,
  );
  assert.match(migration, /GRANT SELECT ON TABLE public\.user_roles TO authenticated;/i);
  assert.match(
    migration,
    /GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public\.user_roles TO service_role;/i,
  );
  assert.doesNotMatch(migration, /GRANT[^;]*\b(?:INSERT|UPDATE|DELETE)\b[^;]*authenticated/i);
});

test("only Admin and Staff roles pass the dashboard role gate", () => {
  assert.equal(isAppRole("admin"), true);
  assert.equal(isAppRole("staff"), true);
  assert.equal(isAppRole(null), false);
  assert.equal(isAppRole("manager"), false);
  assert.match(authRoute, /\.eq\("user_id", data\.user\.id\)/);
  assert.match(authRoute, /return \{ user: data\.user, role: isAppRole\(role\) \? role : null \}/);
  assert.match(authRoute, /Access denied/);
});

test("Admin existence checks role assignments, not profile rows", () => {
  const adminsExistBody = inventoryFunctions.match(
    /export const adminsExist =[\s\S]*?return \{ exists: \(count \?\? 0\) > 0 \};/,
  )?.[0];
  assert.ok(adminsExistBody);
  assert.match(adminsExistBody, /\.from\("user_roles"\)/);
  assert.match(adminsExistBody, /\.eq\("role", "admin"\)/);
  assert.doesNotMatch(adminsExistBody, /\.from\("profiles"\)/);
});

test("account creation requires an authenticated Admin and bootstrap never cleans up accounts", () => {
  const createAccountBody = inventoryFunctions.match(
    /export const createAccount =[\s\S]*?return \{ id: created\.user\.id, email: created\.user\.email, role: data\.role \};/,
  )?.[0];
  assert.ok(createAccountBody);
  assert.match(createAccountBody, /\.middleware\(\[requireSupabaseAuth\]\)/);
  assert.match(createAccountBody, /await requireAdmin\(context\)/);
  assert.match(createAccountBody, /role: data\.role/);

  const setupAdminsBody = inventoryFunctions.match(
    /export const setupAdmins =[\s\S]*?return \{ ok: true \};/,
  )?.[0];
  assert.ok(setupAdminsBody);
  assert.doesNotMatch(setupAdminsBody, /deleteUser|\.delete\(\)/);
  assert.match(setupAdminsBody, /role: "admin"/);
});

test("multiple Admin accounts are supported without hardcoded emails", () => {
  assert.match(inventoryFunctions, /role: z\.enum\(\["admin", "staff"\]\)/);
  assert.doesNotMatch(inventoryFunctions, /@[a-z.-]+\.[a-z]{2}/i);
  assert.match(inventoryFunctions, /export const updateAccountRole/);
});

test("Staff cannot use account-management server functions or change roles directly", () => {
  assert.match(
    inventoryFunctions,
    /export const listAccounts[\s\S]*?await requireAdmin\(context\)/,
  );
  assert.match(
    inventoryFunctions,
    /export const updateAccountRole[\s\S]*?await requireAdmin\(context\)/,
  );
  assert.match(inventoryFunctions, /data\.userId === context\.userId[\s\S]*?own role/);
  assert.match(priorSecurityMigration, /REVOKE INSERT, UPDATE, DELETE ON public\.user_roles/);
});

test("the role-change RPC rejects unauthenticated and non-Admin callers", () => {
  const roleFunction = atomicRoleMigration.match(
    /CREATE OR REPLACE FUNCTION public\.update_account_role[\s\S]*?AS \$\$([\s\S]*?)\$\$;/,
  )?.[1];
  assert.ok(roleFunction);
  assert.match(roleFunction, /_actor_id IS NULL/);
  assert.match(roleFunction, /NOT public\.has_role\(_actor_id, 'admin'::public\.app_role\)/);
  assert.match(
    atomicRoleMigration,
    /REVOKE ALL ON FUNCTION public\.update_account_role\(uuid, public\.app_role\) FROM PUBLIC, anon;/,
  );
  assert.match(
    atomicRoleMigration,
    /GRANT EXECUTE ON FUNCTION public\.update_account_role\(uuid, public\.app_role\) TO authenticated;/,
  );
});

test("the role-change RPC rejects self changes and accounts without an existing role", () => {
  const roleFunction = atomicRoleMigration.match(
    /CREATE OR REPLACE FUNCTION public\.update_account_role[\s\S]*?AS \$\$([\s\S]*?)\$\$;/,
  )?.[1];
  assert.ok(roleFunction);
  assert.match(roleFunction, /IF _actor_id = _target_user_id THEN/);
  assert.match(roleFunction, /IF NOT _target_exists THEN/);
  const selfCheckPosition = roleFunction.indexOf("IF _actor_id = _target_user_id");
  const mutationPosition = roleFunction.indexOf("DELETE FROM public.user_roles");
  assert.ok(selfCheckPosition < mutationPosition);
});

test("serialized role changes cannot demote the final Admin", () => {
  const roleFunction = atomicRoleMigration.match(
    /CREATE OR REPLACE FUNCTION public\.update_account_role[\s\S]*?AS \$\$([\s\S]*?)\$\$;/,
  )?.[1];
  assert.ok(roleFunction);
  const lockPosition = roleFunction.indexOf("pg_advisory_xact_lock");
  const adminCountPosition = roleFunction.indexOf("SELECT count(*)");
  const mutationPosition = roleFunction.indexOf("DELETE FROM public.user_roles");
  assert.ok(lockPosition >= 0);
  assert.ok(lockPosition < adminCountPosition);
  assert.ok(adminCountPosition < mutationPosition);
  assert.match(
    roleFunction,
    /IF _target_is_admin\s+AND _target_is_active\s+AND _requested_role = 'staff'::public\.app_role THEN/,
  );
  assert.match(roleFunction, /IF _admin_count <= 1 THEN/);
});

test("role replacement is a single RPC transaction and the server uses that RPC", () => {
  const roleFunction = atomicRoleMigration.match(
    /CREATE OR REPLACE FUNCTION public\.update_account_role[\s\S]*?AS \$\$([\s\S]*?)\$\$;/,
  )?.[1];
  const updateBody = inventoryFunctions.match(
    /export const updateAccountRole =[\s\S]*?return \{ ok: true, role: data\.role \};/,
  )?.[0];
  assert.ok(roleFunction);
  assert.ok(updateBody);
  assert.match(atomicRoleMigration, /LANGUAGE plpgsql\s+SECURITY DEFINER/);
  assert.match(
    roleFunction,
    /DELETE FROM public\.user_roles[\s\S]*INSERT INTO public\.user_roles \(user_id, role\)/,
  );
  assert.doesNotMatch(updateBody, /\.from\("user_roles"\)[\s\S]*?\.(?:delete|insert)\(/);
  assert.match(updateBody, /context\.supabase\.rpc\("update_account_role"/);
  assert.match(updateBody, /if \(error\) throw new Error\(error\.message\)/);
});

test("operational RLS allows Admin and Staff but account and role data stay protected", async () => {
  const phase1Migration = await readFile(
    new URL(
      "../supabase/migrations/20261122061000_phase1_account_permissions.sql",
      import.meta.url,
    ),
    "utf8",
  );
  assert.match(phase1Migration, /"cat write"[\s\S]*has_role\(auth\.uid\(\), 'staff'\)/i);
  assert.match(phase1Migration, /"product update"[\s\S]*has_role\(auth\.uid\(\), 'staff'\)/i);
  assert.match(phase1Migration, /"movement write"[\s\S]*has_role\(auth\.uid\(\), 'staff'\)/i);
  assert.match(phase1Migration, /account_status text NOT NULL DEFAULT 'active'/i);
  assert.match(phase1Migration, /p\.account_status = 'active'/i);
  assert.match(
    phase1Migration,
    /REVOKE ALL PRIVILEGES ON TABLE public\.profiles[\s\S]*authenticated/i,
  );
});

test("new authenticated users receive no implicit role and existing roles are preserved", () => {
  assert.match(priorSecurityMigration, /INSERT INTO public\.profiles/);
  assert.doesNotMatch(priorSecurityMigration, /INSERT INTO public\.user_roles/);
  assert.doesNotMatch(
    priorSecurityMigration,
    /GRANT[^;]*(INSERT|UPDATE|DELETE)[^;]*authenticated/i,
  );
});
