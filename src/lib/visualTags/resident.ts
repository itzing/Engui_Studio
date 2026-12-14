import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
export type ResidentResult = { values: number[]; inferenceMs: number; device: 'cuda' };
export class ResidentTagger {
  private child: ChildProcessWithoutNullStreams | null = null;
  private buffer = '';
  private pending: { id: string; resolve: (value: ResidentResult) => void; reject: (error: Error) => void; cleanup: () => void } | null = null;
  private ensure() {
    if (this.child) return;
    const child = spawn('/home/engui/joytag-runtime/venv/bin/python', [path.join(process.cwd(), 'workers/eva02/resident.py')], { stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, PYTHONUNBUFFERED: '1' } });
    this.child = child;
    child.stderr.resume(); // Never collect model stderr or private payloads.
    child.stdin.on('error', () => { if(this.child===child)this.stop(); });
    child.on('error', () => { if(this.child===child)this.stop(); });
    child.on('close', () => { if (this.child === child) { this.child = null; this.fail(); } });
    child.stdout.on('data', chunk => {
      this.buffer += chunk.toString('utf8');
      if (this.buffer.length > 2_000_000) { this.stop(); return; }
      let end: number;
      while ((end = this.buffer.indexOf('\n')) >= 0) {
        const line = this.buffer.slice(0, end); this.buffer = this.buffer.slice(end + 1);
        try {
          const result = JSON.parse(line); const pending = this.pending;
          if (!pending || result.id !== pending.id) throw new Error();
          if (result.device !== 'cuda' || !Number.isFinite(result.inferenceMs) || !Array.isArray(result.values) || result.values.length !== 10861 || result.values.some((n: number) => !Number.isFinite(n) || n < 0 || n > 1)) throw new Error();
          this.pending = null; pending.cleanup(); pending.resolve(result);
        } catch { this.stop(); }
      }
    });
  }
  private fail() { const pending = this.pending; this.pending = null; this.buffer = ''; if (pending) { pending.cleanup(); pending.reject(new Error('MODEL_UNAVAILABLE')); } }
  stop() { const child = this.child; this.child = null; if (child) child.kill('SIGTERM'); this.fail(); }
  run(image: string, signal: AbortSignal): Promise<ResidentResult> {
    if (this.pending) return Promise.reject(new Error('BUSY'));
    const data = /^data:image\/(?:jpeg|png);base64,([A-Za-z0-9+/=]+)$/.exec(image)?.[1];
    if (!data || data.length > 16_000_000) return Promise.reject(new Error('MEDIA_UNAVAILABLE'));
    signal.throwIfAborted(); this.ensure();
    return new Promise((resolve, reject) => {
      const abort = () => this.stop(); const timer = setTimeout(abort, 120_000); timer.unref?.();
      signal.addEventListener('abort', abort, { once: true });
      this.pending = { id: randomUUID(), resolve, reject, cleanup: () => { clearTimeout(timer); signal.removeEventListener('abort', abort); } };
      if (signal.aborted) { abort(); return; }
      this.child!.stdin.write(JSON.stringify({ id: this.pending.id, image: data }) + '\n');
    });
  }
}
