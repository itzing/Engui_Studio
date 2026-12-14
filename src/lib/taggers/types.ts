export const TAGGERS = [
  { key: 'eva02', name: 'WD EVA02', revision: 'b25b82a03f7282e41aa2f257a52c7583b710bd1c', count: 10861, threshold: 0.5296 },
  { key: 'swinv2', name: 'WD SwinV2', revision: '627aef95638667ddcaa3ac8ae625e88ea5b02f51', count: 10861, threshold: 0.2653 },
] as const;
export type TaggerKey = typeof TAGGERS[number]['key'];
export const tagger = (key: string) => TAGGERS.find(model => model.key === key);
export type TaggerTarget = { kind: 'gallery' | 'jobs'; targetId: string; outputId: string };
export type TaggerScore = { tag: string; score: number; category?: 'general' | 'character' | 'rating' };
export type TaggerResult = { modelRevision: string; device: 'cuda'; inferenceMs: number; scores: TaggerScore[] };
export type ModelRun = { modelKey: TaggerKey; status: string; result: TaggerResult | null; errorCode: string | null; durationMs: number | null };
export type TaggerView = { id: string; status: string; models: ModelRun[]; errorCode: string | null; durationMs: number | null; createdAt: string; stale: boolean };
export const TAGGER_ERRORS = {
  INVALID_INPUT: 'The tagger request is invalid.',
  NOT_FOUND: 'This image or video result is unavailable in this workspace.',
  BUSY: 'Another tagger comparison is running. Wait for it to finish or cancel it first.',
  REQUEST_CONFLICT: 'This request key belongs to a different source or model selection. Refresh before retrying.',
  MEDIA_UNAVAILABLE: 'The image or video cover could not be prepared.',
  MODEL_UNAVAILABLE: 'The local GPU tagger could not start. Check available GPU memory and try again.',
  INVALID_OUTPUT: 'The tagger returned an invalid result. No result was saved for that model.',
  INTERRUPTED: 'The server restarted or the task was interrupted. Run again.',
  TIMEOUT: 'The tagger did not finish in time.',
  FAILED: 'The tagger could not complete this request.',
} as const;
export type TaggerCode = keyof typeof TAGGER_ERRORS;
export class TaggerError extends Error { constructor(public code: TaggerCode, public status = 400) { super(code); } }
export function taggerCode(error: unknown): TaggerCode {
  const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : '';
  return Object.hasOwn(TAGGER_ERRORS, code) ? code as TaggerCode : 'FAILED';
}
export const taggerErrorMessage = (code: string | null) => TAGGER_ERRORS[code as TaggerCode] || TAGGER_ERRORS.FAILED;
export const pendingTagger = (status: string) => status === 'queued' || status === 'running';
