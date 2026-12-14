import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { localContentPath } from '@/lib/workspaces/files';
import { prisma } from '@/lib/prisma';
import { requireWorkspaceId } from '@/lib/workspaces/context';


// Input comes only from a workspace-owned Gallery row, never a caller URL.
export async function previewImage(url: string): Promise<string> {
  try {
    const workspaceId = requireWorkspaceId();
    if (/[%%\\]/.test(url) || url.split('/').some(p => p === '..' || p === '.') || url.startsWith('@local/')) throw new Error();
    const local = localContentPath(url);
    if (!local) throw new Error();
    const location = '/' + path.relative(path.resolve(process.cwd(), 'public'), local).split(path.sep).join('/');
    const scope = /^\/generations\/gallery\/([^/]+)\//.exec(location);
    if (scope && scope[1] !== workspaceId) throw new Error();
    if (await prisma.workspaceFile.findFirst({ where: { location, storageTarget: 'local', workspaceId: { not: workspaceId } }, select: { id: true } })) throw new Error();
    const root = await fs.realpath(path.join(process.cwd(), 'public'));
    const real = await fs.realpath(local);
    if (!real.startsWith(root + path.sep)) throw new Error();
    const file = await fs.open(real, 'r'); let bytes: Buffer;
    try {
      const stat = await file.stat(); const limit = 25 * 1024 * 1024;
      if (!stat.isFile() || !stat.size || stat.size > limit) throw new Error();
      const buffer = Buffer.alloc(Math.min(stat.size + 1, limit + 1)); let total = 0;
      while (total < buffer.length) { const read = await file.read(buffer, total, buffer.length - total, null); if (!read.bytesRead) break; total += read.bytesRead; }
      if (total > limit) throw new Error(); bytes = buffer.subarray(0, total);
    } finally { await file.close(); }
    const decoder = sharp(bytes, { limitInputPixels: 40_000_000 });
    const meta = await decoder.metadata();
    if (!['png', 'jpeg', 'webp'].includes(meta.format || '') || (meta.pages || 1) !== 1) throw new Error();
    const resized = await decoder.rotate().resize(768, 768, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 90 }).toBuffer();
    return `data:image/jpeg;base64,${resized.toString('base64')}`;
  } catch { throw Object.assign(new Error('MEDIA_UNAVAILABLE'), { code: 'MEDIA_UNAVAILABLE' }); }
}
