import { randomUUID, createHash } from 'node:crypto';
import type { AskModelRun } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { requireWorkspaceId, workspaceContext, getWorkspaceContext } from '@/lib/workspaces/context';
import { withWorkspaceActivity } from '@/lib/workspaces/activity';
import { buildNormalizedOutputs } from '@/lib/gallery/saveOutput';
import { tagModel } from '@/lib/tagPreview/models';
import { visionConfig } from '@/lib/tagPreview/provider';
import { cancelHelperGroup } from '@/lib/runpodHelper/client';
import { reserveVisionTask, releaseVisionTask } from '@/lib/visionTaskLock';
import { askCompletion } from './provider';
import { askImage } from './media';
import { ASK_ERRORS, pendingAsk, type AskCode, type AskTarget, type AskView } from './types';
export class AskError extends Error { constructor(public code: AskCode, public status = 400) { super(code); } }
export function safeAskCode(error: unknown): AskCode {
  const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : '';
  return Object.hasOwn(ASK_ERRORS, code) ? code as AskCode : 'FAILED';
}
const MAX_MS = 15 * 60_000;
type Runtime = { instance: string; active?: { id: string; controller: AbortController }; task?: Promise<void> };
const global = globalThis as typeof globalThis & { enguiAskModelRuntime?: Runtime };
const runtime = global.enguiAskModelRuntime ??= { instance: randomUUID() };
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const targetKey = (target: AskTarget) => JSON.stringify([target.kind, target.targetId, target.outputId]);
export async function resolveAskSource(target: AskTarget) {
  const workspaceId = requireWorkspaceId();
  if (target.kind === 'gallery') {
    if (target.outputId) throw new AskError('INVALID_INPUT');
    const asset = await prisma.galleryAsset.findFirst({ where: { id: target.targetId, workspaceId, trashed: false, type: { in: ['image', 'video'] } }, select: { id: true, type: true, originalUrl: true, thumbnailUrl: true, contentHash: true } });
    if (!asset) throw new AskError('NOT_FOUND', 404);
    return { url: asset.type === 'video' ? asset.thumbnailUrl || '' : asset.originalUrl, jobVideo: false, fingerprint: hash(asset) };
  }
  const job = await prisma.job.findFirst({ where: { id: target.targetId, workspaceId, status: 'completed', type: { in: ['image', 'video'] } }, select: { id: true, type: true, resultUrl: true, thumbnailUrl: true, options: true } });
  const output = job && buildNormalizedOutputs(job).find(item => item.outputId === target.outputId);
  if (!output) throw new AskError('NOT_FOUND', 404);
  return { url: output.url, jobVideo: output.type === 'video', fingerprint: hash([output.outputId, output.type, output.url]) };
}
function view(row: AskModelRun, fingerprint: string): AskView {
  return { id: row.id, modelKey: row.modelKey, question: row.question, answer: row.status === 'completed' ? row.answer : null, status: row.status, errorCode: row.errorCode, durationMs: row.durationMs, createdAt: row.createdAt.toISOString(), stale: row.sourceHash !== fingerprint };
}
export async function recoverAskRuns() {
  const rows = await prisma.askModelRun.findMany({ where: { status: { in: ['queued','running'] }, OR: [{ instanceId: { not: runtime.instance } }, { createdAt: { lt: new Date(Date.now() - MAX_MS - 30000) } }] }, select: { id: true, workspaceId: true, modelKey: true } });
  for (const row of rows) {
    if (row.modelKey === 'qwen3-vl-32b-runpod') await cancelHelperGroup(row.workspaceId, row.id);
    await prisma.askModelRun.updateMany({ where: { id: row.id, status: { in: ['queued','running'] } }, data: { status: 'failed', errorCode: 'INTERRUPTED' } });
  }
}
export async function getAsk(target: AskTarget) {
  const input = await resolveAskSource(target); await recoverAskRuns();
  const row = await prisma.askModelRun.findFirst({ where: { workspaceId: requireWorkspaceId(), targetKey: targetKey(target) }, orderBy: { createdAt: 'desc' } });
  return row ? view(row, input.fingerprint) : null;
}
export async function startAsk(target: AskTarget, question: string, modelKey: string, requestKey: string) {
  if (!question.trim() || question.length > 4000 || !tagModel(modelKey)) throw new AskError('INVALID_INPUT');
  const workspaceId = requireWorkspaceId(), input = await resolveAskSource(target), key = targetKey(target);
  const signature = hash([key, question, modelKey]);
  await recoverAskRuns();
  const previous = await prisma.askModelRun.findFirst({ where: { workspaceId, requestKey } });
  if (previous) { if (previous.requestHash !== signature) throw new AskError('REQUEST_CONFLICT', 409); return view(previous, input.fingerprint); }
  const id = randomUUID();
  if (!reserveVisionTask(id)) throw new AskError('BUSY', 409);
  try {
    if (await prisma.askModelRun.count({ where: { status: { in: ['queued','running'] } } })) throw new AskError('BUSY', 409);
    const config = await visionConfig(modelKey);
    const row = await prisma.askModelRun.create({ data: { id, workspaceId, targetKey: key, assetId: target.kind === 'gallery' ? target.targetId : null, jobId: target.kind === 'jobs' ? target.targetId : null, outputId: target.outputId, requestKey, requestHash: signature, sourceHash: input.fingerprint, instanceId: runtime.instance, modelKey, question, status: 'queued' } });
    const controller = new AbortController(); runtime.active = { id, controller };
    const context = { ...getWorkspaceContext()!, failure: undefined };
    runtime.task = new Promise<void>(resolve => setTimeout(resolve, 0)).then(() => workspaceContext.run(context, async () => {
      const started = Date.now(); const timeout = setTimeout(() => controller.abort('TIMEOUT'), MAX_MS); timeout.unref?.();
      try {
        await withWorkspaceActivity(workspaceId, 'ask-model', async () => {
          const claimed = await prisma.askModelRun.updateMany({ where: { id, status: 'queued' }, data: { status: 'running' } });
          if (!claimed.count) return;
          controller.signal.throwIfAborted();
          const image = await askImage(input.url, input.jobVideo, controller.signal);
          const answer = await askCompletion(config, question, image, id, controller.signal);
          controller.signal.throwIfAborted();
          await prisma.askModelRun.updateMany({ where: { id, workspaceId, status: 'running' }, data: { status: 'completed', answer, durationMs: Date.now() - started, errorCode: null } });
        });
      } catch (error) {
        await prisma.askModelRun.updateMany({ where: { id, status: { in: ['queued','running'] } }, data: { status: controller.signal.reason === 'CANCELLED' ? 'cancelled' : 'failed', errorCode: controller.signal.reason === 'CANCELLED' ? null : controller.signal.aborted ? 'TIMEOUT' : safeAskCode(error), durationMs: Date.now() - started } }).catch(() => undefined);
      } finally { clearTimeout(timeout); releaseVisionTask(id); if (runtime.active?.id === id) runtime.active = undefined; }
    }));
    void runtime.task.catch(() => { releaseVisionTask(id); if (runtime.active?.id === id) runtime.active = undefined; });
    return view(row, input.fingerprint);
  } catch (error) { releaseVisionTask(id); throw error; }
}
export async function cancelAsk(target: AskTarget, id: string) {
  await resolveAskSource(target); const workspaceId = requireWorkspaceId();
  const row = await prisma.askModelRun.findFirst({ where: { id, workspaceId, targetKey: targetKey(target) } });
  if (!row) throw new AskError('NOT_FOUND', 404);
  if (pendingAsk(row.status)) {
    await prisma.askModelRun.updateMany({ where: { id, workspaceId, status: { in: ['queued','running'] } }, data: { status: 'cancelled', errorCode: null } });
    if (runtime.active?.id === id) runtime.active.controller.abort('CANCELLED');
    if (row.modelKey === 'qwen3-vl-32b-runpod') await cancelHelperGroup(workspaceId, id);
  }
  return getAsk(target);
}
