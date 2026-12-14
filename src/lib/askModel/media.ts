import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import sharp from 'sharp';
import { localContentPath } from '@/lib/workspaces/files';
import { requireWorkspaceId } from '@/lib/workspaces/context';
import { prisma } from '@/lib/prisma';
import { previewImage } from '@/lib/tagPreview/media';
const execute = promisify(execFile);
// Only a URL resolved server-side from an owned job can reach this function.
export async function askImage(url: string, jobVideo: boolean, signal: AbortSignal): Promise<string> {
  signal.throwIfAborted();
  if (!jobVideo) return previewImage(url);
  let temporary: string | undefined;
  try {
    if (/[%%\\]/.test(url) || url.split('/').some(p => p === '..' || p === '.') || url.startsWith('@local/')) throw new Error();
    const local = localContentPath(url); if (!local) throw new Error();
    const root = await fs.realpath(path.join(process.cwd(), 'public')); const real = await fs.realpath(local);
    if (!real.startsWith(root + path.sep)) throw new Error();
    const workspaceId = requireWorkspaceId();
    const location = '/' + path.relative(path.resolve(process.cwd(), 'public'), local).split(path.sep).join('/');
    const scope = /^\/generations\/gallery\/([^/]+)\//.exec(location);
    if (scope && scope[1] !== workspaceId) throw new Error();
    if (await prisma.workspaceFile.findFirst({ where: { location, storageTarget: 'local', workspaceId: { not: workspaceId } }, select: { id: true } })) throw new Error();
    temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'engui-ask-cover-'));
    const output = path.join(temporary, 'cover.jpg');
    // Quiet subprocess: never log paths, captured stderr or input content.
    await execute('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', '-ss', '00:00:00', '-i', real, '-frames:v', '1', '-q:v', '4', output], { signal, timeout: 30000, maxBuffer: 1024 * 1024 });
    const image = await sharp(await fs.readFile(output), { limitInputPixels: 40_000_000 }).rotate().resize(768, 768, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 90 }).toBuffer();
    return 'data:image/jpeg;base64,' + image.toString('base64');
  } catch { throw Object.assign(new Error('MEDIA_UNAVAILABLE'), { code: 'MEDIA_UNAVAILABLE' }); }
  finally { if (temporary) await fs.rm(temporary, { recursive: true, force: true }); }
}
