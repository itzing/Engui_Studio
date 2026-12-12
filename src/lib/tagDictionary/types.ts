export const TAG_SOURCES = ['visual', 'prompt', 'both'] as const;
export type TagSource = typeof TAG_SOURCES[number];
export const TAG_SOURCE_LABELS: Record<TagSource, string> = {
  visual: 'Image / video cover',
  prompt: 'Prompt',
  both: 'Image / video cover + prompt',
};
export type TagDefinition = {
  id: string;
  name: string;
  description: string;
  source: TagSource;
  enabled: boolean;
  revision: number;
};
export type TagDraft = Pick<TagDefinition, 'name' | 'description' | 'source' | 'enabled'>;
export const TAG_ERROR_MESSAGES: Record<string, string> = {
  INVALID_INPUT: 'Check the name, description and source.',
  DUPLICATE_NAME: 'A tag with this name already exists, including disabled tags.',
  REVISION_CONFLICT: 'This tag changed elsewhere. Reload the dictionary before saving again.',
  NOT_FOUND: 'This tag is no longer available in this workspace.',
  UNAVAILABLE: 'The tag dictionary is unavailable. Please try again.',
};
