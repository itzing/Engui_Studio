import { withWorkspaceRoute } from '@/lib/workspaces/route';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { permanentlyDeleteGalleryAsset } from '@/lib/galleryCleanup';
import { getPromptVersions, getSourceImagePromptVersions } from '@/lib/promptVersions';
import { resolveGalleryCarouselDimensions } from '@/lib/galleryVideoCarousel';
import { readGenerationSeed, shouldShowGenerationSeed } from '@/lib/generationSeed';

function parseGenerationSnapshot(raw: string | null): Record<string, any> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function toAssetResponse(asset: any, snapshot: Record<string, any>) {
  const promptVersions = getPromptVersions({ prompt: snapshot.prompt, options: snapshot });
  const sourcePromptVersions = getSourceImagePromptVersions(snapshot);
  const mediaDimensions = resolveGalleryCarouselDimensions(snapshot);
  const seed = shouldShowGenerationSeed(asset.type) ? readGenerationSeed(snapshot.seed) : null;
  return {
    id: asset.id,
    workspaceId: asset.workspaceId,
    type: asset.type,
    bucket: asset.bucket,
    originalUrl: asset.originalUrl,
    previewUrl: asset.previewUrl,
    thumbnailUrl: asset.thumbnailUrl,
    favorited: asset.favorited,
    trashed: asset.trashed,
    userTags: asset.userTags ? JSON.parse(asset.userTags) : [],
    autoTags: asset.autoTags ? JSON.parse(asset.autoTags) : [],
    sourceJobId: asset.sourceJobId,
    sourceOutputId: asset.sourceOutputId,
    derivativeStatus: asset.derivativeStatus,
    enrichmentStatus: asset.enrichmentStatus,
    prompt: promptVersions.originalPrompt || null,
    promptTemplate: promptVersions.originalPrompt || null,
    resolvedPrompt: promptVersions.resolvedPrompt,
    sourceImagePrompt: asset.type === 'video' ? sourcePromptVersions.originalPrompt || null : null,
    sourceImageResolvedPrompt: asset.type === 'video' ? sourcePromptVersions.resolvedPrompt : null,
    seed,
    randomizeSeed: snapshot.randomizeSeed === true || snapshot.randomizeSeed === 'true' || snapshot.randomizeSeed === 1 || snapshot.randomizeSeed === '1',
    modelId: typeof snapshot.modelId === 'string' ? snapshot.modelId : null,
    ...mediaDimensions,
    hasSceneSnapshot: !!(snapshot.sceneSnapshot && typeof snapshot.sceneSnapshot === 'object' && snapshot.sceneSnapshot.templateId === 'scene_template_v2'),
    addedToGalleryAt: asset.addedToGalleryAt,
    updatedAt: asset.updatedAt,
  };
}

async function GETImpl(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const asset = await prisma.galleryAsset.findUnique({ where: { id } });

    if (!asset) {
      return NextResponse.json({ success: false, error: 'Gallery asset not found' }, { status: 404 });
    }

    const snapshot = parseGenerationSnapshot(asset.generationSnapshot);

    return NextResponse.json({
      success: true,
      asset: toAssetResponse(asset, snapshot),
    });
  } catch (error: any) {
    console.error('Failed to fetch gallery asset:', error);
    return NextResponse.json({ success: false, error: error.message || 'Internal server error' }, { status: 500 });
  }
}

async function PATCHImpl(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const body = await request.json();
    const bucket = body?.bucket;

    if (bucket !== 'common' && bucket !== 'draft' && bucket !== 'upscale') {
      return NextResponse.json({ success: false, error: 'bucket must be common, draft, or upscale' }, { status: 400 });
    }

    const asset = await prisma.galleryAsset.update({
      where: { id },
      data: { bucket },
    });

    const snapshot = parseGenerationSnapshot(asset.generationSnapshot);

    return NextResponse.json({
      success: true,
      asset: toAssetResponse(asset, snapshot),
    });
  } catch (error: any) {
    console.error('Failed to update gallery asset:', error);
    return NextResponse.json({ success: false, error: error.message || 'Internal server error' }, { status: 500 });
  }
}

async function DELETEImpl(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const permanent = new URL(request.url).searchParams.get('permanent') === 'true';

    if (!permanent) {
      return NextResponse.json({ success: false, error: 'permanent=true is required' }, { status: 400 });
    }

    const result = await permanentlyDeleteGalleryAsset(id);
    return NextResponse.json({ success: true, deletedAssetId: result.id });
  } catch (error: any) {
    console.error('Failed to permanently delete gallery asset:', error);
    return NextResponse.json({ success: false, error: error.message || 'Internal server error' }, { status: 500 });
  }
}

export const GET = withWorkspaceRoute(GETImpl, 'content');
export const PATCH = withWorkspaceRoute(PATCHImpl, 'content');
export const DELETE = withWorkspaceRoute(DELETEImpl, 'content');
