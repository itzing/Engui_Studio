import { spawn } from 'node:child_process';
import path from 'node:path';
import { tagger, TaggerError, type TaggerResult, type TaggerKey } from './types';
export function parseTagger(value: string, modelKey: TaggerKey): TaggerResult {
  try {
    const model = tagger(modelKey); if (!model) throw new Error();
    const result = JSON.parse(value) as TaggerResult;
    if (result.modelRevision !== model.revision || result.device !== 'cuda' || !Number.isFinite(result.inferenceMs) || result.inferenceMs < 0 || !Array.isArray(result.scores) || result.scores.length !== model.count) throw new Error();
    const seen = new Set<string>();
    for (const item of result.scores) {
      if (typeof item.tag !== 'string' || !item.tag || item.tag.length > 200 || seen.has(item.tag) || !Number.isFinite(item.score) || item.score < 0 || item.score > 1) throw new Error();
      if (item.category !== undefined && !['general', 'character', 'rating'].includes(item.category)) throw new Error();
      seen.add(item.tag);
    }
    result.scores.sort((a,b) => b.score - a.score || a.tag.localeCompare(b.tag));
    return { modelRevision: result.modelRevision, device: 'cuda', inferenceMs: result.inferenceMs, scores: result.scores.map(item => ({ tag: item.tag, score: item.score, ...(item.category ? { category: item.category } : {}) })) };
  } catch { throw new TaggerError('INVALID_OUTPUT', 502); }
}
export async function runTagger(image: string, signal: AbortSignal, modelKey: TaggerKey): Promise<TaggerResult> {
  signal.throwIfAborted();
  if (!tagger(modelKey)) throw new TaggerError('INVALID_INPUT');
  const match = /^data:image\/(?:jpeg|png);base64,([A-Za-z0-9+/=]+)$/.exec(image);
  if (!match || match[1].length > 16_000_000) throw new TaggerError('MEDIA_UNAVAILABLE');
  return new Promise((resolve, reject) => {
    const child = spawn('/home/engui/joytag-runtime/venv/bin/python', [path.join(process.cwd(), 'workers', modelKey, 'infer.py')], {
      stdio: ['pipe', 'pipe', 'ignore'], env: { ...process.env, PYTHONUNBUFFERED: '1' },
    });
    let text = '', length = 0, failed = false;
    const stop = () => { child.kill('SIGTERM'); };
    signal.addEventListener('abort', stop, { once: true });
    if (signal.aborted) stop();
    child.stdin.on('error', () => undefined);
    child.stdout.on('data', chunk => {
      length += chunk.length;
      if (length > 2_000_000) { failed = true; stop(); return; }
      text += chunk.toString('utf8');
    });
    child.on('error', () => { signal.removeEventListener('abort', stop); reject(new TaggerError('MODEL_UNAVAILABLE', 503)); });
    child.on('close', code => {
      signal.removeEventListener('abort', stop);
      if (signal.aborted) { reject(new TaggerError('TIMEOUT', 408)); return; }
      if (code !== 0 || failed) { reject(new TaggerError('MODEL_UNAVAILABLE', 503)); return; }
      try { resolve(parseTagger(text, modelKey)); } catch (error) { reject(error); }
    });
    child.stdin.end(Buffer.from(match[1], 'base64'));
  });
}
