import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockPrisma } = vi.hoisted(() => ({
  mockPrisma: {
    workspace: { findUnique: vi.fn(async () => ({ id: 'ws-1', userId: 'user-with-settings', lifecycle: 'active', revision: 0 })) },
    galleryAsset: {
      findUnique: vi.fn(),
    },
  },
}));

vi.mock('@/lib/prisma', () => ({
  prisma: mockPrisma,
}));

import { GET } from '@/app/api/gallery/assets/[id]/route';

describe('GET /api/gallery/assets/[id]', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns normalized gallery asset details with prompt and modelId from generationSnapshot', async () => {
    mockPrisma.galleryAsset.findUnique.mockResolvedValue({
      id: 'asset-1',
      workspaceId: 'ws-1',
      type: 'image',
      originalUrl: '/original.png',
      previewUrl: '/preview.png',
      thumbnailUrl: '/thumb.png',
      favorited: true,
      trashed: false,
      userTags: JSON.stringify(['portrait']),
      autoTags: JSON.stringify(['studio']),
      sourceJobId: 'job-1',
      sourceOutputId: 'output-1',
      derivativeStatus: 'completed',
      enrichmentStatus: 'completed',
      generationSnapshot: JSON.stringify({ prompt: 'cinematic portrait', seed: '48392', randomizeSeed: 'true', modelId: 'flux-krea' }),
      addedToGalleryAt: new Date('2026-04-20T10:00:00Z'),
      updatedAt: new Date('2026-04-20T10:05:00Z'),
    });

    const response = await GET(new Request('http://localhost/api/gallery/assets/asset-1', { headers: { 'x-workspace-id': 'ws-1' } }) as any, {
      params: Promise.resolve({ id: 'asset-1' }),
    });
    const json = await response.json();

    expect(response.status).toBe(200);
    expect(json.success).toBe(true);
    expect(json.asset).toMatchObject({
      id: 'asset-1',
      prompt: 'cinematic portrait',
      modelId: 'flux-krea',
      seed: 48392,
      randomizeSeed: true,
      userTags: ['portrait'],
      autoTags: ['studio'],
      sourceJobId: 'job-1',
    });
  });

  it('returns resolved prompt details from generationSnapshot', async () => {
    mockPrisma.galleryAsset.findUnique.mockResolvedValue({
      id: 'asset-1',
      workspaceId: 'ws-1',
      type: 'image',
      originalUrl: '/original.png',
      previewUrl: '/preview.png',
      thumbnailUrl: '/thumb.png',
      favorited: false,
      trashed: false,
      userTags: JSON.stringify([]),
      autoTags: JSON.stringify([]),
      sourceJobId: 'job-1',
      sourceOutputId: 'output-1',
      derivativeStatus: 'completed',
      enrichmentStatus: 'completed',
      generationSnapshot: JSON.stringify({
        prompt: 'portrait, {hairColor}',
        promptTemplate: 'portrait, {hairColor}',
        resolvedPrompt: 'portrait, blonde hair',
        modelId: 'z-image',
      }),
      addedToGalleryAt: new Date('2026-04-20T10:00:00Z'),
      updatedAt: new Date('2026-04-20T10:05:00Z'),
    });

    const response = await GET(new Request('http://localhost/api/gallery/assets/asset-1', { headers: { 'x-workspace-id': 'ws-1' } }) as any, {
      params: Promise.resolve({ id: 'asset-1' }),
    });
    const json = await response.json();

    expect(response.status).toBe(200);
    expect(json.asset).toMatchObject({
      prompt: 'portrait, {hairColor}',
      promptTemplate: 'portrait, {hairColor}',
      resolvedPrompt: 'portrait, blonde hair',
    });
  });

  it('returns source image prompt versions for video assets', async () => {
    mockPrisma.galleryAsset.findUnique.mockResolvedValue({
      id: 'asset-1',
      workspaceId: 'ws-1',
      type: 'video',
      originalUrl: '/original.mp4',
      previewUrl: '/preview.mp4',
      thumbnailUrl: '/thumb.jpg',
      favorited: false,
      trashed: false,
      userTags: JSON.stringify([]),
      autoTags: JSON.stringify([]),
      sourceJobId: 'job-1',
      sourceOutputId: 'output-1',
      derivativeStatus: 'completed',
      enrichmentStatus: 'completed',
      generationSnapshot: JSON.stringify({
        prompt: 'video motion prompt',
        videoPrompt: 'video {motion|pose} prompt',
        resolvedVideoPrompt: 'video motion prompt',
        seed: 998877,
        modelId: 'wan22',
        sourceImageGenerationSnapshot: {
          promptTemplate: 'source {red|blue} dress',
          prompt: 'source red dress',
          resolvedPrompt: 'source blue dress',
          modelId: 'z-image',
        },
      }),
      addedToGalleryAt: new Date('2026-04-20T10:00:00Z'),
      updatedAt: new Date('2026-04-20T10:05:00Z'),
    });

    const response = await GET(new Request('http://localhost/api/gallery/assets/asset-1', { headers: { 'x-workspace-id': 'ws-1' } }) as any, {
      params: Promise.resolve({ id: 'asset-1' }),
    });
    const json = await response.json();

    expect(response.status).toBe(200);
    expect(json.asset).toMatchObject({
      type: 'video',
      prompt: 'video {motion|pose} prompt',
      resolvedPrompt: 'video motion prompt',
      sourceImagePrompt: 'source {red|blue} dress',
      sourceImageResolvedPrompt: 'source blue dress',
      seed: 998877,
    });
  });
});
