import { createHash } from 'node:crypto';
import { prisma } from '@/lib/prisma';
import { requireWorkspaceId } from '@/lib/workspaces/context';
import { buildNormalizedOutputs } from '@/lib/gallery/saveOutput';
import { TaggerError, type TaggerTarget } from './types';
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export async function resolveTaggerSource(target: TaggerTarget) {
  const workspaceId = requireWorkspaceId();
  if (target.kind === 'gallery') {
    if (target.outputId) throw new TaggerError('INVALID_INPUT');
    const asset = await prisma.galleryAsset.findFirst({ where: { id: target.targetId, workspaceId, trashed: false, type: { in: ['image', 'video'] } }, select: { id: true, type: true, originalUrl: true, thumbnailUrl: true, contentHash: true } });
    if (!asset) throw new TaggerError('NOT_FOUND', 404);
    return { url: asset.type === 'video' ? asset.thumbnailUrl || '' : asset.originalUrl, jobVideo: false, fingerprint: hash(asset) };
  }
  const job = await prisma.job.findFirst({ where: { id: target.targetId, workspaceId, status: 'completed', type: { in: ['image', 'video'] } }, select: { id: true, type: true, resultUrl: true, thumbnailUrl: true, options: true } });
  const output = job && buildNormalizedOutputs(job).find(item => item.outputId === target.outputId);
  if (!output) throw new TaggerError('NOT_FOUND', 404);
  return { url: output.url, jobVideo: output.type === 'video', fingerprint: hash([output.outputId, output.type, output.url]) };
}
