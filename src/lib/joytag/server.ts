import { randomUUID, createHash } from 'node:crypto';
import type { JoyTagRun } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { requireWorkspaceId, workspaceContext, getWorkspaceContext } from '@/lib/workspaces/context';
import { withWorkspaceActivity } from '@/lib/workspaces/activity';
import { resolveAskSource } from '@/lib/askModel/server';
import { askImage } from '@/lib/askModel/media';
import { reserveVisionTask, releaseVisionTask } from '@/lib/visionTaskLock';
import { runJoyTag } from './provider';
import { JoyTagError, joyTagCode, pendingJoyTag, JOYTAG_REVISION, type JoyTagTarget, type JoyTagView, type JoyTagResult } from './types';
const MAX_MS = 120_000;
type Runtime = { instance: string; reserved?: string; active?: { id: string; controller: AbortController }; task?: Promise<void> };
const global = globalThis as typeof globalThis & { enguiJoyTagRuntime?: Runtime };
const runtime = global.enguiJoyTagRuntime ??= { instance: randomUUID() };
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const keyOf = (target: JoyTagTarget) => JSON.stringify([target.kind, target.targetId, target.outputId]);
function view(row: JoyTagRun, fingerprint: string): JoyTagView {
  return { id: row.id, result: row.status === 'completed' && row.resultJson ? JSON.parse(row.resultJson) as JoyTagResult : null, status: row.status, errorCode: row.errorCode, durationMs: row.durationMs, createdAt: row.createdAt.toISOString(), stale: row.sourceHash !== fingerprint };
}
export async function recoverJoyTagRuns() {
  await prisma.joyTagRun.updateMany({ where: { status: { in: ['queued','running'] }, OR: [{ instanceId: { not: runtime.instance } }, { createdAt: { lt: new Date(Date.now() - MAX_MS - 30000) } }] }, data: { status: 'failed', errorCode: 'INTERRUPTED' } });
}
export async function getJoyTag(target: JoyTagTarget) {
  const input = await resolveAskSource(target); await recoverJoyTagRuns();
  const row = await prisma.joyTagRun.findFirst({ where: { workspaceId: requireWorkspaceId(), targetKey: keyOf(target) }, orderBy: { createdAt: 'desc' } });
  return row ? view(row, input.fingerprint) : null;
}
export async function startJoyTag(target: JoyTagTarget, requestKey: string) {
  const workspaceId = requireWorkspaceId(), input = await resolveAskSource(target), key = keyOf(target);
  const signature = hash([key, JOYTAG_REVISION]);
  await recoverJoyTagRuns();
  const previous = await prisma.joyTagRun.findFirst({ where: { workspaceId, requestKey } });
  if (previous) { if (previous.requestHash !== signature) throw new JoyTagError('REQUEST_CONFLICT', 409); return view(previous, input.fingerprint); }
  if (runtime.reserved) throw new JoyTagError('BUSY', 409);
  const id = randomUUID();
  if (!reserveVisionTask(id)) throw new JoyTagError('BUSY', 409);
  runtime.reserved = id;
  try {
    if (await prisma.joyTagRun.count({ where: { status: { in: ['queued','running'] } } })) throw new JoyTagError('BUSY', 409);
    const row = await prisma.joyTagRun.create({ data: { id, workspaceId, targetKey: key, assetId: target.kind === 'gallery' ? target.targetId : null, jobId: target.kind === 'jobs' ? target.targetId : null, outputId: target.outputId, requestKey, requestHash: signature, sourceHash: input.fingerprint, instanceId: runtime.instance, status: 'queued' } });
    const controller = new AbortController(); runtime.active = { id, controller };
    const context = { ...getWorkspaceContext()!, failure: undefined };
    runtime.task = new Promise<void>(resolve => setTimeout(resolve, 0)).then(() => workspaceContext.run(context, async () => {
      const started = Date.now(); const timeout = setTimeout(() => controller.abort('TIMEOUT'), MAX_MS); timeout.unref?.();
      try {
        await withWorkspaceActivity(workspaceId, 'joytag', async () => {
          const claimed = await prisma.joyTagRun.updateMany({ where: { id, status: 'queued' }, data: { status: 'running' } });
          if (!claimed.count) return;
          controller.signal.throwIfAborted();
          const image = await askImage(input.url, input.jobVideo, controller.signal);
          const result = await runJoyTag(image, controller.signal);
          controller.signal.throwIfAborted();
          await prisma.joyTagRun.updateMany({ where: { id, workspaceId, status: 'running' }, data: { status: 'completed', resultJson: JSON.stringify(result), durationMs: Date.now() - started, errorCode: null } });
        });
      } catch (error) {
        await prisma.joyTagRun.updateMany({ where: { id, status: { in: ['queued','running'] } }, data: { status: controller.signal.reason === 'CANCELLED' ? 'cancelled' : 'failed', errorCode: controller.signal.reason === 'CANCELLED' ? null : controller.signal.aborted ? 'TIMEOUT' : joyTagCode(error), durationMs: Date.now() - started } }).catch(() => undefined);
      } finally { clearTimeout(timeout); releaseVisionTask(id); if (runtime.reserved === id) runtime.reserved = undefined; if (runtime.active?.id === id) runtime.active = undefined; }
    }));
    void runtime.task.catch(() => { releaseVisionTask(id); if (runtime.reserved === id) runtime.reserved = undefined; if (runtime.active?.id === id) runtime.active = undefined; });
    return view(row, input.fingerprint);
  } catch (error) { releaseVisionTask(id); if (runtime.reserved === id) runtime.reserved = undefined; throw error; }
}
export async function cancelJoyTag(target: JoyTagTarget, id: string) {
  await resolveAskSource(target); const workspaceId = requireWorkspaceId();
  const row = await prisma.joyTagRun.findFirst({ where: { id, workspaceId, targetKey: keyOf(target) } });
  if (!row) throw new JoyTagError('NOT_FOUND', 404);
  if (pendingJoyTag(row.status)) {
    await prisma.joyTagRun.updateMany({ where: { id, workspaceId, status: { in: ['queued','running'] } }, data: { status: 'cancelled', errorCode: null } });
    if (runtime.active?.id === id) runtime.active.controller.abort('CANCELLED');
  }
  return getJoyTag(target);
}
