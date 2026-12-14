export async function register() {
  if (process.env.ENGUI_ISOLATED_VALIDATION === '1') return;
  if (process.env.NEXT_RUNTIME && process.env.NEXT_RUNTIME !== 'nodejs') {
    return;
  }

  const { startGalleryDerivativeWorker } = await import('@/lib/galleryDerivativeQueue');
  startGalleryDerivativeWorker();
  const { startVisualIndexWorker } = await import('@/lib/visualTags/worker');
  startVisualIndexWorker();
  const { startHelperSupervisor } = await import('@/lib/runpodHelper/client');
  startHelperSupervisor();
  const { recoverTaggerRuns } = await import('@/lib/taggers/server');
  await recoverTaggerRuns().catch(() => undefined);
  const { startRunPodSupervisor } = await import('@/lib/runpodSupervisor');
  startRunPodSupervisor();
  const { startWorkspaceDeletionWorker } = await import('@/lib/workspaces/deletion');
  startWorkspaceDeletionWorker();
  const { startMcpWorker } = await import('@/lib/mcp/worker');
  startMcpWorker();
  const { startCardBatchWorker } = await import('@/lib/batch-cards/worker');
  startCardBatchWorker();
}
