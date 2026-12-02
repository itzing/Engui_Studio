import { getSourceImagePromptVersions } from '@/lib/promptVersions';

export const MISSING_SOURCE_PROMPT = 'The source image has no saved prompt. Choose an image with generation metadata or turn off Add prompt.';

export function sourceImagePromptText(snapshot: unknown): string {
  const versions = getSourceImagePromptVersions({ sourceImageGenerationSnapshot: snapshot });
  return (versions.resolvedPrompt || versions.originalPrompt).trim();
}

// Source text is frozen historical metadata: never expand its wildcards/Character tags again.
export function prependVideoSourcePrompt(videoPrompt: string, snapshot: unknown, addPrompt: boolean): string {
  if (!addPrompt) return videoPrompt;
  const source = sourceImagePromptText(snapshot);
  if (!source) throw new Error(MISSING_SOURCE_PROMPT);
  return videoPrompt.trim() ? `${source}\n\n${videoPrompt}` : source;
}

export function videoPromptReuse(prompt: string, options: Record<string, unknown>) {
  return {
    prompt: options.addPrompt === true && typeof options.inputVideoPrompt === 'string'
      ? options.inputVideoPrompt : prompt,
    addPrompt: options.addPrompt === true && typeof options.inputVideoPrompt === 'string',
  };
}
