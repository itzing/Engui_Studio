import { createHash } from 'node:crypto';
import type { TagDefinition } from '@/lib/tagDictionary/types';
import { getPromptVersions, getSourceImagePromptVersions } from '@/lib/promptVersions';
import { PREVIEW_ERRORS, type Verdict } from './types';
export class PreviewError extends Error {
  constructor(public code: keyof typeof PREVIEW_ERRORS, public status = 400) { super(code); }
}
export function safeCode(error: unknown): string { return error instanceof PreviewError ? error.code : 'UNAVAILABLE'; }
export const fingerprint = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const vocabularyFingerprint = (tags: TagDefinition[]) => fingerprint(tags);
export type PreviewAsset = { id: string; type: string; contentHash: string; originalUrl: string; thumbnailUrl: string | null; generationSnapshot: string | null };
export const assetFingerprint = (asset: PreviewAsset) => fingerprint(asset);
export function savedPrompt(asset: PreviewAsset): string {
  let snapshot: Record<string, unknown> = {};
  try { const parsed = JSON.parse(asset.generationSnapshot || '{}'); if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) snapshot = parsed; } catch { /* No saved prompt. */ }
  const main = getPromptVersions({ options: snapshot });
  const source = getSourceImagePromptVersions(snapshot);
  return [main.resolvedPrompt || main.originalPrompt, asset.type === 'video' ? source.resolvedPrompt || source.originalPrompt : ''].filter(Boolean).join('\n\n');
}
export function tagChunks(tags: TagDefinition[]): TagDefinition[][] {
  if (tags.length > 100) throw new PreviewError('INPUT_TOO_LARGE');
  const chunks: TagDefinition[][] = []; let chunk: TagDefinition[] = []; let size = 0;
  for (const tag of tags) {
    const length = tag.name.length + tag.description.length + 100;
    if (chunk.length && (size + length > 2300 || chunk.length >= 8)) { chunks.push(chunk); chunk = []; size = 0; }
    chunk.push(tag); size += length;
  }
  if (chunk.length) chunks.push(chunk);
  return chunks;
}
export function parseDecisions(raw: string, count: number): Verdict[] {
  try {
    const value = JSON.parse(raw);
    if (!value || Array.isArray(value) || typeof value !== 'object' || Object.keys(value).length !== count) throw new Error();
    return Array.from({ length: count }, (_, i) => {
      const verdict = value[`T${i}`];
      if (!['yes', 'no', 'unclear'].includes(verdict)) throw new Error();
      return verdict as Verdict;
    });
  } catch { throw new PreviewError('INVALID_OUTPUT', 502); }
}
