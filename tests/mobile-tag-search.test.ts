import { describe, expect, it } from 'vitest';
import { insertTagCompletion, submittedTagQuery, tagCompletion, tagSuggestionContext, tagSuggestionParams } from '@/lib/mobile/tagSearch';
import { parseTagFilter } from '@/lib/visualTags/filter';

describe('mobile tag completion', () => {
  it('uses the token at the caret and keeps previous terms', () => {
    const input = 'blue_square rou';
    const token = tagCompletion(input, input.length)!;
    expect(token.prefix).toBe('rou');
    expect(insertTagCompletion(input, token, 'round_shape')).toEqual({ text: 'blue_square round_shape ', caret: 24 });
  });
  it('replaces a partially edited middle token and keeps following terms', () => {
    const input = 'blue_square rouxxxxx green';
    const token = tagCompletion(input, 15)!;
    expect(token.prefix).toBe('rou');
    expect(insertTagCompletion(input, token, 'round_shape')).toEqual({ text: 'blue_square round_shape green', caret: 24 });
  });
  it('does not open completion for an empty token after a selected tag', () => {
    expect(tagCompletion('blue_square ', 12)).toBeNull();
    expect(tagCompletion('', 0)).toBeNull();
  });
  it('keeps negative filters and canonicalizes inserted labels', () => {
    const input = '-BLU';
    expect(insertTagCompletion(input, tagCompletion(input, 4)!, 'Blue Square')).toEqual({ text: '-blue_square ', caret: 13 });
  });
  it('leaves explicit any expressions, comma lists and quoted tags alone', () => {
    for (const input of ['any:blue', 'blue,round', '"blue']) expect(tagCompletion(input, input.length)).toBeNull();
  });
  it('submits bare space-separated tags as AND without changing saved-feed operators', () => {
    expect(parseTagFilter(submittedTagQuery('blue_square round_shape '))).toEqual({ all: ['blue_square', 'round_shape'], any: [], none: [] });
    expect(submittedTagQuery(' blue_square any:red,green -yellow ')).toBe('blue_square any:red,green -yellow');
  });
});

it('constrains suggestions by completed terms before and after the token being edited', () => {
  const input = 'blue_square rou green';
  const token = tagCompletion(input, 15)!;
  const params = tagSuggestionParams(token.prefix, tagSuggestionContext(input, token), { bucket: 'draft', type: 'video', favoritesOnly: true, onlyTrashed: false });
  expect(params.get('suggest')).toBe('rou');
  expect(parseTagFilter(params.get('q')!).all).toEqual(['blue_square', 'green']);
  expect(params.get('q')).not.toContain('rou');
  expect(Object.fromEntries(params)).toMatchObject({ bucket: 'draft', type: 'video', favoritesOnly: 'true', onlyTrashed: 'false' });
});
it('does not use the incomplete first token as a required tag', () => {
  const input = 'blu';
  expect(tagSuggestionContext(input, tagCompletion(input, input.length)!)).toBe('');
});
