import { registerWorkspaceFile } from '@/lib/workspaces/files';
import { enqueueGalleryDerivative, runGalleryDerivativeTick } from '@/lib/galleryDerivativeQueue';
import { requireWorkspaceId } from '@/lib/workspaces/context';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import sharp from 'sharp';
import { prisma } from '@/lib/prisma';
import { ffmpegService } from '@/lib/ffmpegService';

function resolveLocalPathFromUrl(url: string): string | null {
  if (!url || !url.startsWith('/')) return null;
  const root = path.resolve(process.cwd(), 'public');
  const target = path.resolve(root, '.' + decodeURIComponent(url.split('?')[0]));
  return target.startsWith(root + path.sep) ? target : null;
}

function ensurePublicDir(dirPath: string) {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

function buildDerivativeFileName(assetId: string, originalUrl: string, suffix: string, ext: string) {
  return `${assetId}-${suffix}-${crypto.createHash('md5').update(originalUrl).digest('hex').slice(0, 8)}.${ext}`;
}

async function buildImageDerivatives(asset: { id: string; workspaceId: string; originalUrl: string }) {
  const inputPath = resolveLocalPathFromUrl(asset.originalUrl);
  if (!inputPath || !fs.existsSync(inputPath)) {
    throw new Error('SOURCE_UNAVAILABLE');
  }

  const derivativesDir = path.join(process.cwd(), 'public', 'generations', 'gallery', asset.workspaceId, 'derived');
  ensurePublicDir(derivativesDir);

  const previewName = buildDerivativeFileName(asset.id, asset.originalUrl, 'preview', 'webp');
  const thumbnailName = buildDerivativeFileName(asset.id, asset.originalUrl, 'thumb', 'webp');
  const previewPath = path.join(derivativesDir, previewName);
  const thumbnailPath = path.join(derivativesDir, thumbnailName);

  { await registerWorkspaceFile(previewPath); await sharp(inputPath)
    .rotate()
    .resize(1600, 1600, { fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 82 })
    .toFile(previewPath); }

  { await registerWorkspaceFile(thumbnailPath); await sharp(inputPath)
    .rotate()
    .resize(480, 480, { fit: 'cover', position: 'centre' })
    .webp({ quality: 76 })
    .toFile(thumbnailPath); }

  return {
    previewUrl: `/generations/gallery/${asset.workspaceId}/derived/${previewName}`,
    thumbnailUrl: `/generations/gallery/${asset.workspaceId}/derived/${thumbnailName}`,
  };
}

async function buildVideoThumbnail(asset: { id: string; workspaceId: string; originalUrl: string }) {
  const inputPath = resolveLocalPathFromUrl(asset.originalUrl);
  if (!inputPath || !fs.existsSync(inputPath)) {
    throw new Error('SOURCE_UNAVAILABLE');
  }

  const ffmpegAvailable = await ffmpegService.isFFmpegAvailable();
  if (!ffmpegAvailable) throw new Error('FFMPEG_UNAVAILABLE');

  const derivativesDir = path.join(process.cwd(), 'public', 'generations', 'gallery', asset.workspaceId, 'derived');
  ensurePublicDir(derivativesDir);

  const fileName = buildDerivativeFileName(asset.id, asset.originalUrl, 'poster', 'jpg');
  const outputPath = path.join(derivativesDir, fileName);

  await ffmpegService.extractVideoFrame(inputPath, outputPath, {
    position: 'first',
    quality: 4,
    format: 'jpg',
  });

  return `/generations/gallery/${asset.workspaceId}/derived/${fileName}`;
}

function needsGeneratedImageDerivatives(asset: { originalUrl: string; previewUrl: string | null; thumbnailUrl: string | null }) {
  return !asset.previewUrl || !asset.thumbnailUrl || asset.previewUrl === asset.originalUrl || asset.thumbnailUrl === asset.originalUrl;
}

export async function buildGalleryDerivativeFiles(asset: { id: string; workspaceId: string; type: string; originalUrl: string; previewUrl: string | null; thumbnailUrl: string | null }, attemptId: string) {
  const named = { ...asset, id: `${asset.id}-${attemptId}` };
  if (asset.type === 'image') return buildImageDerivatives(named);
  if (asset.type === 'video') return { previewUrl: asset.previewUrl || asset.originalUrl, thumbnailUrl: await buildVideoThumbnail(named) };
  throw new Error('UNSUPPORTED_MEDIA');
}

export async function generateGalleryDerivatives(assetId: string) {
  const workspaceId = requireWorkspaceId();
  const owner = await prisma.galleryAsset.findFirst({ where: { id: assetId, workspaceId, trashed: false }, select: { id: true } });
  if (!owner) throw new Error('Gallery asset not found');
  await enqueueGalleryDerivative(assetId, true);
  await runGalleryDerivativeTick({assetId, workspaceId});
  return prisma.galleryAsset.findUniqueOrThrow({ where: {id: assetId}, select: {id: true, derivativeStatus: true, thumbnailUrl: true, previewUrl: true} });
}

export function queueGalleryDerivatives(assetId: string) {
  // The insert trigger is the durable source of truth, including MCP imports.
  // Keep old callers as an idempotent wake-up path, without process-only work.
  void enqueueGalleryDerivative(assetId).catch(() => undefined);
}

export async function backfillGalleryDerivatives(workspaceId: string, limit = 50, assetIds: string[] = []) {
  const uniqueAssetIds = Array.from(new Set(assetIds.map((assetId) => assetId.trim()).filter(Boolean)));
  if (uniqueAssetIds.length > 0) {
    const assets = await prisma.galleryAsset.findMany({
      where: {
        workspaceId,
        id: { in: uniqueAssetIds },
        type: { in: ['image', 'video'] },
      },
      orderBy: { addedToGalleryAt: 'desc' },
      take: limit,
      select: {
        id: true,
        type: true,
        originalUrl: true,
        previewUrl: true,
        thumbnailUrl: true,
      },
    });
    return runGalleryDerivativeBackfill(assets, limit);
  }

  const assets = await prisma.galleryAsset.findMany({
    where: {
      workspaceId,
      OR: [
        { derivativeStatus: 'pending' },
        { derivativeStatus: 'failed' },
        { previewUrl: null },
        { thumbnailUrl: null },
      ],
    },
    orderBy: { addedToGalleryAt: 'desc' },
    take: limit,
    select: {
      id: true,
      type: true,
      originalUrl: true,
      previewUrl: true,
      thumbnailUrl: true,
    },
  });

  const staleImageAssets = await prisma.galleryAsset.findMany({
    where: {
      workspaceId,
      type: 'image',
      derivativeStatus: 'completed',
    },
    orderBy: { addedToGalleryAt: 'desc' },
    take: limit,
    select: {
      id: true,
      type: true,
      originalUrl: true,
      previewUrl: true,
      thumbnailUrl: true,
    },
  });

  const staleVideoAssets = await prisma.galleryAsset.findMany({
    where: {
      workspaceId,
      type: 'video',
      derivativeStatus: 'completed',
    },
    orderBy: { addedToGalleryAt: 'desc' },
    take: limit,
    select: {
      id: true,
      type: true,
      originalUrl: true,
      previewUrl: true,
      thumbnailUrl: true,
    },
  });

  const candidates = new Map();
  for (const asset of [...assets, ...staleImageAssets.filter(needsGeneratedImageDerivatives), ...staleVideoAssets]) {
    candidates.set(asset.id, asset);
  }

  return runGalleryDerivativeBackfill(Array.from(candidates.values()), limit);
}

async function runGalleryDerivativeBackfill(
  candidates: Array<{ id: string; type: string; originalUrl: string; previewUrl: string | null; thumbnailUrl: string | null }>,
  limit: number,
) {
  const results = [] as Array<{ id: string; derivativeStatus: string; thumbnailUrl: string | null; previewUrl: string | null }>;

  for (const asset of candidates.slice(0, limit)) {
    try {
      const updated = await generateGalleryDerivatives(asset.id);
      results.push({
        id: updated.id,
        derivativeStatus: updated.derivativeStatus,
        thumbnailUrl: updated.thumbnailUrl,
        previewUrl: updated.previewUrl,
      });
    } catch {
      const failed = await prisma.galleryAsset.findUnique({
        where: { id: asset.id },
        select: { id: true, derivativeStatus: true, thumbnailUrl: true, previewUrl: true },
      });
      if (failed) {
        results.push(failed);
      }
    }
  }

  return {
    processed: results.length,
    results,
  };
}
