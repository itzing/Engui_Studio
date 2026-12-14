import { canonicalTag } from '@/lib/visualTags/filter';

export type TagCompletion = { start: number; end: number; prefix: string; modifier: string };
/** Complete only the token being edited. Advanced any/quoted expressions stay intact. */
export function tagCompletion(text: string, caret: number): TagCompletion | null {
  const position = Math.max(0, Math.min(text.length, caret));
  let start = position, end = position;
  while (start > 0 && !/\s/.test(text[start - 1])) start--;
  while (end < text.length && !/\s/.test(text[end])) end++;
  const token = text.slice(start, end);
  if (/[",:]/.test(token)) return null;
  const modifier = token.startsWith('-') ? '-' : '';
  const prefix = canonicalTag(text.slice(start + modifier.length, position));
  return prefix ? { start, end, prefix, modifier } : null;
}

export function insertTagCompletion(text: string, token: TagCompletion, name: string) {
  const tag = token.modifier + canonicalTag(name);
  const before = text.slice(0, token.start);
  const after = text.slice(token.end).replace(/^\s+/, '');
  return { text: before + tag + ' ' + after, caret: before.length + tag.length + 1 };
}

// Bare space-separated tags already mean AND in the shared indexed parser.
// Preserve explicit advanced operators and quoted tags from saved feeds.
export const submittedTagQuery = (text: string) => text.trim();

export type TagSuggestionOptions = {
  bucket?: string; type?: string; favoritesOnly?: boolean; onlyTrashed?: boolean;
  includeLandscape?: boolean; includePortrait?: boolean;
};

/** All completed tokens constrain suggestions; the edited token is only a prefix. */
export function tagSuggestionContext(text: string, token: TagCompletion) {
  return (text.slice(0, token.start) + text.slice(token.end)).trim();
}

export function tagSuggestionParams(prefix: string, query: string, options: TagSuggestionOptions = {}) {
  const params = new URLSearchParams({ suggest: prefix, q: query });
  for (const key of ['bucket', 'type', 'favoritesOnly', 'onlyTrashed', 'includeLandscape', 'includePortrait'] as const) {
    const value = options[key];
    if (value !== undefined) params.set(key, String(value));
  }
  return params;
}
