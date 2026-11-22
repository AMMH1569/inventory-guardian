export type BootstrapStatus = "pending" | "completed" | "failed";
type FinishedBootstrapStatus = Exclude<BootstrapStatus, "pending">;

type BootstrapError = { code?: string; message: string };

export async function claimInitialBootstrap(
  insertClaim: () => Promise<{ data: { id: number } | null; error: BootstrapError | null }>,
  readClaim: () => Promise<{
    data: { status: BootstrapStatus } | null;
    error: BootstrapError | null;
  }>,
): Promise<void> {
  const { data, error } = await insertClaim();
  if (error?.code === "23505") {
    const existing = await readClaim();
    if (existing.error) {
      throw new Error(`Initial Admin setup is already claimed: ${existing.error.message}`);
    }
    throw new Error(
      existing.data
        ? `Initial Admin setup is already claimed (status: ${existing.data.status}).`
        : "Initial Admin setup is already claimed.",
    );
  }
  if (error) throw new Error(`Could not claim initial Admin setup: ${error.message}`);
  if (!data) throw new Error("Could not confirm the initial Admin setup claim");
}

export async function runInitialBootstrap(
  provision: () => Promise<void>,
  updateStatus: (status: FinishedBootstrapStatus, failureReason?: string) => Promise<void>,
): Promise<void> {
  try {
    await provision();
  } catch (error) {
    const reason = error instanceof Error ? error.message : "Unknown setup failure";
    try {
      await updateStatus("failed", reason);
    } catch (statusError) {
      const statusReason =
        statusError instanceof Error ? statusError.message : "Unknown state update failure";
      throw new Error(
        `Initial Admin setup failed: ${reason}. Failed to persist the failed state: ${statusReason}. The claim may remain pending.`,
      );
    }
    throw new Error(`Initial Admin setup failed and is marked failed: ${reason}`);
  }

  await updateStatus("completed");
}
