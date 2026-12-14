import { reserveVisionTask, releaseVisionTask } from '@/lib/visionTaskLock';
import { cancelHelperGroup } from '@/lib/runpodHelper/client';
import { randomUUID } from 'node:crypto';
import type { TagModelPreview as TagPreview } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { requireWorkspaceId, workspaceContext, getWorkspaceContext } from '@/lib/workspaces/context';
import { withWorkspaceActivity } from '@/lib/workspaces/activity';
import type { TagDefinition } from '@/lib/tagDictionary/types';
import { assetFingerprint, vocabularyFingerprint, savedPrompt, validateTagCount, fingerprint, PreviewError, safeCode, type PreviewAsset } from './core';
import { previewImage } from './media';
import { visionConfig, prepareVision, loadVisionModel, recognizeTagTest, type VisionConfig } from './provider';
import { TAG_PREVIEW_RULE, type PreviewResult, type TagPreviewView, type TagPreviewCollection } from './types';
import { DEFAULT_TAG_MODEL, TAG_MODELS, tagModel, publicTagModels } from './models';
const MAX_RUN_MS = 15 * 60_000;
const pendingStatuses = ['queued', 'running'];
type Runtime = { instance: string; reserved: boolean; active?: { comparisonId: string; controller: AbortController }; task?: Promise<void> };
const shared = globalThis as typeof globalThis & { enguiTagPreviewRuntime?: Runtime };
const runtime = shared.enguiTagPreviewRuntime ??= { instance: randomUUID(), reserved: false };
const assetSelect = { id: true, type: true, contentHash: true, originalUrl: true, thumbnailUrl: true, generationSnapshot: true } as const;
async function inputs(assetId: string) {
  const workspaceId = requireWorkspaceId();
  const asset = await prisma.galleryAsset.findFirst({ where: { id: assetId, workspaceId, trashed: false, type: { in: ['image', 'video'] } }, select: assetSelect });
  if (!asset) throw new PreviewError('NOT_FOUND', 404);
  const tags = await prisma.tagDefinition.findMany({ where: { workspaceId, enabled: true }, orderBy: { id: 'asc' }, select: { id: true, name: true, description: true, source: true, enabled: true, revision: true } }) as TagDefinition[];
  return { asset, tags };
}
function view(row: TagPreview, asset: PreviewAsset, tags: TagDefinition[]): TagPreviewView {
  const profile = tagModel(row.modelKey);
  return { id: row.id, modelKey: row.modelKey, modelLabel: profile?.label || row.modelKey, comparisonId: row.comparisonId,
    durationMs: row.durationMs, loadMs: row.loadMs,
    inputFingerprint: fingerprint([row.assetHash, row.vocabularyHash, row.ruleVersion]),
    status: row.status as TagPreviewView['status'], errorCode: row.errorCode,
    createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(), model: row.model, ruleVersion: row.ruleVersion,
    stale: row.assetHash !== assetFingerprint(asset) || row.vocabularyHash !== vocabularyFingerprint(tags) || row.ruleVersion !== TAG_PREVIEW_RULE || row.modelRevision !== profile?.revision,
    result: row.status === 'completed' && row.resultJson ? JSON.parse(row.resultJson) : null };
}
async function recover(rows: TagPreview[]) {
  return Promise.all(rows.map(async row => {
    const age = Date.now() - (row.startedAt || row.createdAt).getTime();
    if (pendingStatuses.includes(row.status) && (row.instanceId !== runtime.instance || age > MAX_RUN_MS * (row.status === 'queued' ? TAG_MODELS.length : 1) + 30_000)) {
      if (row.modelKey === 'qwen3-vl-32b-runpod') await cancelHelperGroup(row.workspaceId,row.id);
      await prisma.tagModelPreview.updateMany({ where: { id: row.id, status: { in: pendingStatuses } }, data: { status: 'failed', errorCode: 'INTERRUPTED' } });
      return { ...row, status: 'failed', errorCode: 'INTERRUPTED' };
    }
    return row;
  }));
}
async function rowsFor(assetId: string) {
  return recover(await prisma.tagModelPreview.findMany({ where: { assetId, workspaceId: requireWorkspaceId(), modelKey: { in: TAG_MODELS.map(model => model.id) } }, orderBy: { modelKey: 'asc' } }));
}
function collection(rows: TagPreview[], asset: PreviewAsset, tags: TagDefinition[]): TagPreviewCollection {
  return { models: publicTagModels(), previews: rows.map(row => view(row, asset, tags)) };
}
export async function getTagPreviews(assetId: string) {
  const { asset, tags } = await inputs(assetId);
  return collection(await rowsFor(assetId), asset, tags);
}
// Legacy callers can still request the original model preview.
export async function getTagPreview(assetId: string) { return (await getTagPreviews(assetId)).previews.find(row => row.modelKey === DEFAULT_TAG_MODEL) || null; }
async function execute(rows: TagPreview[], asset: PreviewAsset, tags: TagDefinition[], configs: Map<string, VisionConfig>, batchController: AbortController) {
  try {
    await withWorkspaceActivity(rows[0].workspaceId, 'manual-tag-comparison', async () => {
      for (const row of rows) {
        if (batchController.signal.aborted) break;
        const controller = new AbortController();
        const abort = () => controller.abort('CANCELLED');
        batchController.signal.addEventListener('abort', abort, { once: true });
        const start = Date.now();
        const timeout = setTimeout(() => controller.abort('TIMEOUT'), MAX_RUN_MS); timeout.unref?.();
        let loadMs: number | null = null;
        try {
          const updated = await prisma.tagModelPreview.updateMany({ where: { id: row.id, status: 'queued' }, data: { status: 'running', startedAt: new Date() } });
          if (!updated.count) continue;
          const signal = controller.signal; signal.throwIfAborted();
          const config = { ...configs.get(row.modelKey)!, context: { requestKey: row.id, signal } };
          const visualTags = tags.filter(tag => tag.source !== 'prompt');
          const promptTags = tags.filter(tag => tag.source !== 'visual');
          const prompt = savedPrompt(asset);
          const image = visualTags.length ? await previewImage(asset.type === 'video' ? asset.thumbnailUrl || '' : asset.originalUrl) : undefined;
          signal.throwIfAborted();
          if (config.provider !== 'runpod' && (visualTags.length || (promptTags.length && prompt))) {
            const loadStart = Date.now(); await prepareVision(signal); await loadVisionModel(config, signal); loadMs = Date.now() - loadStart;
          }
          signal.throwIfAborted();
          const { visual, prompt: text } = (image || (prompt && promptTags.length))
            ? await recognizeTagTest(config, tags, { ...(image ? {image} : {}), ...(prompt && promptTags.length ? {prompt} : {}) }, signal)
            : {visual: new Map(), prompt: new Map()};
          signal.throwIfAborted();
          const result: PreviewResult = { mediaKind: asset.type as 'image' | 'video', promptAvailable: !!prompt,
            tags: tags.map(tag => ({ id: tag.id, name: tag.name, revision: tag.revision, visual: visual.get(tag.id) || 'not_checked', prompt: text.get(tag.id) || 'not_checked' })) };
          await prisma.tagModelPreview.updateMany({ where: { id: row.id, workspaceId: row.workspaceId, status: 'running' }, data: { status: 'completed', resultJson: JSON.stringify(result), errorCode: null, durationMs: Date.now() - start, loadMs } });
        } catch (error) {
          const cancelled = batchController.signal.aborted;
          await prisma.tagModelPreview.updateMany({ where: { id: row.id, status: { in: pendingStatuses } }, data: {
            status: cancelled ? 'cancelled' : 'failed', errorCode: cancelled ? null : controller.signal.aborted ? 'TIMEOUT' : safeCode(error), durationMs: Date.now() - start, loadMs,
          } }).catch(() => undefined);
        } finally { clearTimeout(timeout); batchController.signal.removeEventListener('abort', abort); }
      }
    });
  } finally {
    await prisma.tagModelPreview.updateMany({ where: { comparisonId: rows[0].comparisonId, status: { in: pendingStatuses } }, data: batchController.signal.aborted ? { status: 'cancelled', errorCode: null } : { status: 'failed', errorCode: 'UNAVAILABLE' } }).catch(() => undefined);
    releaseVisionTask('tag-preview'); runtime.active = undefined; runtime.reserved = false;
  }
}
export async function startTagPreview(assetId: string, requestKey: string, modelIds: string[] = [DEFAULT_TAG_MODEL]) {
  const workspaceId = requireWorkspaceId();
  if (!modelIds.length || modelIds.length > TAG_MODELS.length || new Set(modelIds).size !== modelIds.length || modelIds.some(id => !tagModel(id))) throw new PreviewError('INVALID_MODELS');
  const { asset, tags } = await inputs(assetId);
  const existing = await rowsFor(assetId);
  const retry = existing.filter(row => row.requestKey === requestKey);
  if (retry.length) {
    if (retry.length !== modelIds.length || retry.some(row => !modelIds.includes(row.modelKey))) throw new PreviewError('INVALID_INPUT');
    return collection(existing, asset, tags);
  }
  if (!tags.length) throw new PreviewError('EMPTY_DICTIONARY');
  validateTagCount(tags);
  if (tags.some(tag => tag.source !== 'visual') && savedPrompt(asset).length > 8000) throw new PreviewError('INPUT_TOO_LARGE');
  if (runtime.reserved || existing.some(row => pendingStatuses.includes(row.status))) throw new PreviewError('BUSY', 409);
  if (!reserveVisionTask('tag-preview')) throw new PreviewError('BUSY', 409);
  runtime.reserved = true;
  try {
    const configs = new Map<string, VisionConfig>();
    for (const id of modelIds) configs.set(id, await visionConfig(id));
    const comparisonId = randomUUID();
    const rows = await prisma.$transaction(modelIds.map(modelKey => {
      const profile = tagModel(modelKey)!;
      const data = { id: randomUUID(), workspaceId, assetId, modelKey, modelRevision: profile.revision, comparisonId, requestKey, instanceId: runtime.instance, status: 'queued', errorCode: null,
        vocabularyHash: vocabularyFingerprint(tags), assetHash: assetFingerprint(asset), model: configs.get(modelKey)!.model, ruleVersion: TAG_PREVIEW_RULE,
        resultJson: null, createdAt: new Date(), startedAt: null, durationMs: null, loadMs: null };
      return prisma.tagModelPreview.upsert({ where: { assetId_modelKey: { assetId, modelKey } }, create: data, update: data });
    }));
    const controller = new AbortController(); runtime.active = { comparisonId, controller };
    const context = { ...getWorkspaceContext()!, failure: undefined };
    runtime.task = new Promise<void>(resolve => setTimeout(resolve, 0)).then(() => workspaceContext.run(context, () => execute(rows, asset, tags, configs, controller)));
    void runtime.task.catch(() => { releaseVisionTask('tag-preview'); runtime.active = undefined; runtime.reserved = false; });
    return collection([...existing.filter(row => !modelIds.includes(row.modelKey)), ...rows], asset, tags);
  } catch (error) { releaseVisionTask('tag-preview'); runtime.reserved = false; throw error; }
}
export async function cancelTagPreview(assetId: string, id: string) {
  const workspaceId = requireWorkspaceId();
  const row = await prisma.tagModelPreview.findFirst({ where: { assetId, workspaceId, id } });
  if (!row) throw new PreviewError('NOT_FOUND', 404);
  if (pendingStatuses.includes(row.status) && row.comparisonId) {
    const remoteRows = await prisma.tagModelPreview.findMany({ where: { assetId,workspaceId,comparisonId:row.comparisonId,modelKey:'qwen3-vl-32b-runpod' },select:{id:true} });
    for (const remote of remoteRows) await cancelHelperGroup(workspaceId,remote.id);
    if (runtime.active?.comparisonId === row.comparisonId) runtime.active.controller.abort('CANCELLED');
    await prisma.tagModelPreview.updateMany({ where: { assetId, workspaceId, comparisonId: row.comparisonId, status: { in: pendingStatuses } }, data: { status: 'cancelled', errorCode: null } });
  }
  return getTagPreviews(assetId);
}
