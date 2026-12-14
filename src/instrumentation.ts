export async function register() {
  if (process.env.ENGUI_ISOLATED_VALIDATION === '1') return;
  if (process.env.NEXT_RUNTIME && process.env.NEXT_RUNTIME !== 'nodejs') {
    return;
  }

  const { startHelperSupervisor } = await import('@/lib/runpodHelper/client');
  startHelperSupervisor();
  const { recoverJoyTagRuns } = await import('@/lib/joytag/server');
  await recoverJoyTagRuns().catch(() => undefined);
  const { recoverAskRuns } = await import('@/lib/askModel/server');
  await recoverAskRuns().catch(() => undefined);
  const { startRunPodSupervisor } = await import('@/lib/runpodSupervisor');
  startRunPodSupervisor();
  const { startWorkspaceDeletionWorker } = await import('@/lib/workspaces/deletion');
  startWorkspaceDeletionWorker();
  const { startMcpWorker } = await import('@/lib/mcp/worker');
  startMcpWorker();
  const { startCardBatchWorker } = await import('@/lib/batch-cards/worker');
  startCardBatchWorker();
}
