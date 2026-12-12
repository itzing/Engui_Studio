import { randomUUID } from 'node:crypto';
import type { TagPreview } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { requireWorkspaceId, workspaceContext, getWorkspaceContext } from '@/lib/workspaces/context';
import { withWorkspaceActivity } from '@/lib/workspaces/activity';
import type { TagDefinition } from '@/lib/tagDictionary/types';
import { assetFingerprint, vocabularyFingerprint, savedPrompt, tagChunks, PreviewError, safeCode, type PreviewAsset } from './core';
import { previewImage } from './media';
import { visionConfig, prepareVision, recognizeTags, type VisionConfig } from './provider';
import { TAG_PREVIEW_RULE, type PreviewResult, type TagPreviewView } from './types';
const MAX_RUN_MS = 15 * 60_000;
type Runtime = { instance: string; reserved: boolean; active?: { id: string; controller: AbortController }; task?: Promise<void> };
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
  return { id: row.id, status: row.status as TagPreviewView['status'], errorCode: row.errorCode,
    createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(), model: row.model, ruleVersion: row.ruleVersion,
    stale: row.assetHash !== assetFingerprint(asset) || row.vocabularyHash !== vocabularyFingerprint(tags) || row.ruleVersion !== TAG_PREVIEW_RULE,
    result: row.status === 'completed' && row.resultJson ? JSON.parse(row.resultJson) : null };
}
async function recover(row: TagPreview | null) {
  if (row?.status === 'running' && (row.instanceId !== runtime.instance || Date.now() - row.createdAt.getTime() > MAX_RUN_MS + 30_000)) {
    await prisma.tagPreview.updateMany({ where: { id: row.id, status: 'running' }, data: { status: 'failed', errorCode: 'INTERRUPTED' } });
    return { ...row, status: 'failed', errorCode: 'INTERRUPTED' };
  }
  return row;
}
export async function getTagPreview(assetId: string) {
  const { asset, tags } = await inputs(assetId);
  const row = await recover(await prisma.tagPreview.findFirst({ where: { assetId, workspaceId: requireWorkspaceId() } }));
  return row ? view(row, asset, tags) : null;
}
async function execute(row: TagPreview, asset: PreviewAsset, tags: TagDefinition[], config: VisionConfig, controller: AbortController) {
  const signal = controller.signal;
  const timeout = setTimeout(() => controller.abort('TIMEOUT'), MAX_RUN_MS);
  timeout.unref?.();
  try {
    await withWorkspaceActivity(row.workspaceId, 'manual-tag-preview', async () => {
      signal.throwIfAborted();
      const visualTags = tags.filter(tag => tag.source !== 'prompt');
      const promptTags = tags.filter(tag => tag.source !== 'visual');
      const prompt = savedPrompt(asset);
      // A video is never opened; only the stored thumbnail is read.
      const image = visualTags.length ? await previewImage(asset.type === 'video' ? asset.thumbnailUrl || '' : asset.originalUrl) : undefined;
      signal.throwIfAborted();
      if (visualTags.length || (promptTags.length && prompt)) await prepareVision(signal);
      signal.throwIfAborted();
      const visual = image ? await recognizeTags(config, visualTags, { image }, signal) : new Map();
      const text = prompt && promptTags.length ? await recognizeTags(config, promptTags, { prompt }, signal) : new Map();
      signal.throwIfAborted();
      const result: PreviewResult = { mediaKind: asset.type as 'image' | 'video', promptAvailable: !!prompt,
        tags: tags.map(tag => ({ id: tag.id, name: tag.name, revision: tag.revision, visual: visual.get(tag.id) || 'not_checked', prompt: text.get(tag.id) || 'not_checked' })) };
      await prisma.tagPreview.updateMany({ where: { id: row.id, workspaceId: row.workspaceId, status: 'running' }, data: { status: 'completed', resultJson: JSON.stringify(result), errorCode: null } });
    });
  } catch (error) {
    const cancelled = signal.aborted && signal.reason !== 'TIMEOUT';
    await prisma.tagPreview.updateMany({ where: { id: row.id, workspaceId: row.workspaceId, status: 'running' }, data: {
      status: cancelled ? 'cancelled' : 'failed', errorCode: cancelled ? null : signal.aborted ? 'TIMEOUT' : safeCode(error),
    } }).catch(() => undefined); // Never log an exception carrying input or model output.
  } finally { clearTimeout(timeout); runtime.active = undefined; runtime.reserved = false; }
}
export async function startTagPreview(assetId: string, requestKey: string) {
  const workspaceId = requireWorkspaceId();
  const { asset, tags } = await inputs(assetId);
  const existing = await recover(await prisma.tagPreview.findFirst({ where: { assetId, workspaceId } }));
  if (existing && (existing.requestKey === requestKey || existing.status === 'running')) return view(existing, asset, tags);
  if (!tags.length) throw new PreviewError('EMPTY_DICTIONARY');
  tagChunks(tags);
  if (tags.some(tag => tag.source !== 'visual') && savedPrompt(asset).length > 4000) throw new PreviewError('INPUT_TOO_LARGE');
  if (runtime.reserved) throw new PreviewError('BUSY', 409);
  runtime.reserved = true;
  try {
    const config = await visionConfig();
    const data = { id: randomUUID(), workspaceId, assetId, requestKey, instanceId: runtime.instance, status: 'running', errorCode: null,
      vocabularyHash: vocabularyFingerprint(tags), assetHash: assetFingerprint(asset), model: config.model, ruleVersion: TAG_PREVIEW_RULE, resultJson: null, createdAt: new Date() };
    const row = await prisma.tagPreview.upsert({ where: { assetId }, create: data, update: data });
    const controller = new AbortController(); runtime.active = { id: row.id, controller };
    const context = { ...getWorkspaceContext()!, failure: undefined };
    // One explicit single-item operation, not a background Gallery scanner. A restart is not auto-replayed.
    runtime.task = new Promise<void>(resolve => setTimeout(resolve, 0)).then(() => workspaceContext.run(context, () => execute(row, asset, tags, config, controller)));
    // execute sanitizes operational errors; protect even unexpected bookkeeping failures.
    void runtime.task.catch(() => { runtime.active = undefined; runtime.reserved = false; });
    return view(row, asset, tags);
  } catch (error) { runtime.reserved = false; throw error; }
}
export async function cancelTagPreview(assetId: string, id: string) {
  const workspaceId = requireWorkspaceId();
  const row = await prisma.tagPreview.findFirst({ where: { assetId, workspaceId, id } });
  if (!row) throw new PreviewError('NOT_FOUND', 404);
  if (row.status === 'running') {
    if (runtime.active?.id === id) runtime.active.controller.abort('CANCELLED');
    await prisma.tagPreview.updateMany({ where: { id, workspaceId, status: 'running' }, data: { status: 'cancelled', errorCode: null } });
  }
  return getTagPreview(assetId);
}
