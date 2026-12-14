import type { TagModelOption } from './models';
export const TAG_PREVIEW_RULE = 'tag-preview-v2-adaptive';
export type Verdict = 'yes' | 'no' | 'unclear' | 'not_checked';
export type PreviewTag = { id: string; name: string; revision: number; visual: Verdict; prompt: Verdict };
export type PreviewResult = { tags: PreviewTag[]; mediaKind: 'image' | 'video'; promptAvailable: boolean };
export type TagPreviewView = {
  id: string; modelKey: string; modelLabel: string; comparisonId: string | null; inputFingerprint: string;
  durationMs: number | null; loadMs: number | null;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled'; errorCode: string | null;
  createdAt: string; updatedAt: string; model: string; ruleVersion: string; stale: boolean;
  result: PreviewResult | null;
};
export type TagPreviewCollection = { models: TagModelOption[]; previews: TagPreviewView[] };
export const PREVIEW_ERRORS: Record<string, string> = {
  NOT_FOUND: 'This image or video is no longer available in this workspace.',
  EMPTY_DICTIONARY: 'Add or enable tags in this workspace’s dictionary first.',
  BUSY: 'Another tag test is running. Please try again when it finishes.',
  MEDIA_UNAVAILABLE: 'The local image or video cover is unavailable. No video frames were read.',
  MODEL_UNAVAILABLE: 'The selected vision model is unavailable. Please try again.',
  MODEL_DISABLED: 'Enable the local Vision Prompt Helper in Settings first.',
  INVALID_OUTPUT: 'The model did not return valid tag decisions. Please retry.',
  INPUT_TOO_LARGE: 'The input exceeds the selected model’s context or the test limits: 100 enabled tags and 8000 saved-prompt characters (video and source image combined). Shorten the prompt or a tag definition, or choose a model with more context.',
  TIMEOUT: 'The tag test timed out. You can retry.',
  INTERRUPTED: 'The test was interrupted by a service restart. Please retry.',
  INVALID_MODELS: 'Choose one or more available models, without duplicates.',
  INVALID_INPUT: 'The request is invalid. Reload this page and try again.',
  UNAVAILABLE: 'The tag test is unavailable. Please try again.',
};
export const previewErrorMessage = (code: unknown) => PREVIEW_ERRORS[typeof code === 'string' ? code : ''] || PREVIEW_ERRORS.UNAVAILABLE;
