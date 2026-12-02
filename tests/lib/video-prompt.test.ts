import { expect, it } from 'vitest';
import { prependVideoSourcePrompt, videoPromptReuse } from '@/lib/create/videoPrompt';
it('uses resolved historical text literally, original fallback, and source-only prompt', () => {
  expect(prependVideoSourcePrompt('Move', { prompt: 'Template', resolvedPrompt: 'Frozen {a|b}' }, true)).toBe('Frozen {a|b}\n\nMove');
  expect(prependVideoSourcePrompt('', { prompt: ' Original ' }, true)).toBe('Original');
  expect(prependVideoSourcePrompt(' Move ', null, false)).toBe(' Move ');
  expect(() => prependVideoSourcePrompt('Move', { prompt: ' ' }, true)).toThrow('no saved prompt');
  expect(videoPromptReuse('Prefix\n\nMove', { addPrompt: true, inputVideoPrompt: 'Move' })).toEqual({ prompt: 'Move', addPrompt: true });
  expect(videoPromptReuse('Legacy combined', {})).toEqual({ prompt: 'Legacy combined', addPrompt: false });
});
