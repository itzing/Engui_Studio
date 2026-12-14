import { randomUUID, createHash } from 'node:crypto';
import type { JoyTagRun } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { requireWorkspaceId, workspaceContext, getWorkspaceContext } from '@/lib/workspaces/context';
import { withWorkspaceActivity } from '@/lib/workspaces/activity';
import { prepareVisualInput } from '@/lib/visualInput/media';
import { resolveTaggerSource } from './source';
import { reserveVisionTask, releaseVisionTask } from '@/lib/visionTaskLock';
import { runTagger } from './provider';
import { TaggerError, taggerCode, pendingTagger, tagger, type TaggerTarget, type TaggerView, type TaggerResult, type TaggerKey, type ModelRun } from './types';
const MAX_MS = 240_000;
type Runtime = { instance: string; reserved?: string; active?: { id: string; controller: AbortController }; task?: Promise<void> };
const global = globalThis as typeof globalThis & { enguiTaggerRuntime?: Runtime };
const runtime = global.enguiTaggerRuntime ??= { instance: randomUUID() };
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const keyOf = (target: TaggerTarget) => JSON.stringify([target.kind, target.targetId, target.outputId]);
const encoded = (models: ModelRun[]) => JSON.stringify({ version: 2, models });
// Keep existing private JoyTag rows readable. No destructive migration and no content logging.
function view(row: JoyTagRun, fingerprint: string): TaggerView {
  let models: ModelRun[] = [];
  if (row.resultJson) {
    const saved = JSON.parse(row.resultJson) as { version?: number; models?: ModelRun[] } & TaggerResult;
    models = saved.version === 2 && Array.isArray(saved.models) ? saved.models : [{ modelKey: 'joytag', status: row.status, result: saved, errorCode: row.errorCode, durationMs: row.durationMs }];
  }
  if (!models.length) models = [{ modelKey: 'joytag', status: row.status, result: null, errorCode: row.errorCode, durationMs: row.durationMs }];
  // Terminal group state always wins over an unfinished saved model snapshot.
  models = models.map(model => !pendingTagger(row.status) && pendingTagger(model.status)
    ? { ...model, status: row.status === 'cancelled' ? 'cancelled' : 'failed', errorCode: row.errorCode, result: null }
    : model);
  return { id: row.id, models, status: row.status, errorCode: row.errorCode, durationMs: row.durationMs, createdAt: row.createdAt.toISOString(), stale: row.sourceHash !== fingerprint };
}
export async function recoverTaggerRuns() {
  await prisma.joyTagRun.updateMany({ where: { status: { in: ['queued','running'] }, OR: [{ instanceId: { not: runtime.instance } }, { createdAt: { lt: new Date(Date.now() - MAX_MS - 30000) } }] }, data: { status: 'failed', errorCode: 'INTERRUPTED' } });
}
export async function getTaggers(target: TaggerTarget) {
  const input = await resolveTaggerSource(target); await recoverTaggerRuns();
  const row = await prisma.joyTagRun.findFirst({ where: { workspaceId: requireWorkspaceId(), targetKey: keyOf(target) }, orderBy: { createdAt: 'desc' } });
  return row ? view(row, input.fingerprint) : null;
}
export async function startTaggers(target: TaggerTarget, requestKey: string, selected: TaggerKey[]) {
  if (!selected.length || selected.length > 2 || new Set(selected).size !== selected.length || selected.some(key => !tagger(key))) throw new TaggerError('INVALID_INPUT');
  const workspaceId = requireWorkspaceId(), input = await resolveTaggerSource(target), key = keyOf(target);
  const keys = [...selected].sort();
  const signature = hash([key, keys.map(key => [key, tagger(key)!.revision])]);
  await recoverTaggerRuns();
  const previous = await prisma.joyTagRun.findFirst({ where: { workspaceId, requestKey } });
  if (previous) { if (previous.requestHash !== signature) throw new TaggerError('REQUEST_CONFLICT', 409); return view(previous, input.fingerprint); }
  if (runtime.reserved) throw new TaggerError('BUSY', 409);
  const id = randomUUID();
  if (!reserveVisionTask(id)) throw new TaggerError('BUSY', 409);
  runtime.reserved = id;
  try {
    if (await prisma.joyTagRun.count({ where: { status: { in: ['queued','running'] } } })) throw new TaggerError('BUSY', 409);
    const models: ModelRun[] = selected.map(modelKey => ({ modelKey, status: 'queued', result: null, errorCode: null, durationMs: null }));
    const row = await prisma.joyTagRun.create({ data: { id, workspaceId, targetKey: key, assetId: target.kind === 'gallery' ? target.targetId : null, jobId: target.kind === 'jobs' ? target.targetId : null, outputId: target.outputId, requestKey, requestHash: signature, sourceHash: input.fingerprint, instanceId: runtime.instance, status: 'queued', resultJson: encoded(models) } });
    const controller = new AbortController(); runtime.active = { id, controller };
    const context = { ...getWorkspaceContext()!, failure: undefined };
    runtime.task = new Promise<void>(resolve => setTimeout(resolve, 0)).then(() => workspaceContext.run(context, async () => {
      const started = Date.now(); const timeout = setTimeout(() => controller.abort('TIMEOUT'), MAX_MS); timeout.unref?.();
      const save = async () => {
        controller.signal.throwIfAborted();
        const updated = await prisma.joyTagRun.updateMany({ where: { id, workspaceId, status: 'running' }, data: { resultJson: encoded(models), durationMs: Date.now() - started } });
        if (!updated.count) throw new TaggerError('INTERRUPTED');
      };
      try {
        await withWorkspaceActivity(workspaceId, 'taggers', async () => {
          const claimed = await prisma.joyTagRun.updateMany({ where: { id, status: 'queued' }, data: { status: 'running' } });
          if (!claimed.count) return;
          controller.signal.throwIfAborted();
          const image = await prepareVisualInput(input.url, input.jobVideo, controller.signal);
          for (const model of models) {
            controller.signal.throwIfAborted();
            model.status = 'running'; await save();
            const modelStarted = Date.now();
            try {
              const result = await runTagger(image, controller.signal, model.modelKey);
              controller.signal.throwIfAborted();
              model.result = result; model.status = 'completed';
            } catch (error) {
              if (controller.signal.aborted) throw error;
              model.status = 'failed'; model.errorCode = taggerCode(error);
            }
            model.durationMs = Date.now() - modelStarted;
            await save(); // Persist each model before starting the next; no all-or-nothing loss.
          }
          const completed = models.some(model => model.status === 'completed');
          await prisma.joyTagRun.updateMany({ where: { id, workspaceId, status: 'running' }, data: { status: completed ? 'completed' : 'failed', resultJson: encoded(models), durationMs: Date.now() - started, errorCode: completed ? null : models[0].errorCode } });
        });
      } catch (error) {
        const cancelled = controller.signal.reason === 'CANCELLED';
        const code = cancelled ? null : controller.signal.aborted ? 'TIMEOUT' : taggerCode(error);
        for (const model of models) if (pendingTagger(model.status)) { model.status = cancelled ? 'cancelled' : 'failed'; model.errorCode = code; }
        await prisma.joyTagRun.updateMany({ where: { id, status: { in: ['queued','running'] } }, data: { status: cancelled ? 'cancelled' : 'failed', resultJson: encoded(models), errorCode: code, durationMs: Date.now() - started } }).catch(() => undefined);
      } finally { clearTimeout(timeout); releaseVisionTask(id); if (runtime.reserved === id) runtime.reserved = undefined; if (runtime.active?.id === id) runtime.active = undefined; }
    }));
    void runtime.task.catch(() => { releaseVisionTask(id); if (runtime.reserved === id) runtime.reserved = undefined; if (runtime.active?.id === id) runtime.active = undefined; });
    return view(row, input.fingerprint);
  } catch (error) { releaseVisionTask(id); if (runtime.reserved === id) runtime.reserved = undefined; throw error; }
}
export async function cancelTaggers(target: TaggerTarget, id: string) {
  await resolveTaggerSource(target); const workspaceId = requireWorkspaceId();
  const row = await prisma.joyTagRun.findFirst({ where: { id, workspaceId, targetKey: keyOf(target) } });
  if (!row) throw new TaggerError('NOT_FOUND', 404);
  if (pendingTagger(row.status)) {
    await prisma.joyTagRun.updateMany({ where: { id, workspaceId, status: { in: ['queued','running'] } }, data: { status: 'cancelled', errorCode: null } });
    if (runtime.active?.id === id) runtime.active.controller.abort('CANCELLED');
  }
  return getTaggers(target);
}
