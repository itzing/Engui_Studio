/**
 * @vitest-environment jsdom
 */
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import MobileGalleryDetailsScreen from '@/components/mobile/gallery/MobileGalleryDetailsScreen';
import type { MobileGalleryDetail } from '@/hooks/gallery/useMobileGalleryDetails';
import { writeMobileDetailsSnapshot } from '@/lib/mobile/detailsNavigation';

const mocks = vi.hoisted(() => ({ push: vi.fn(), fetch: vi.fn(), persistReuse: vi.fn() }));
vi.mock('@/lib/workspaces/useWorkspaceFetch', () => ({ useWorkspaceFetch: () => mocks.fetch }));
vi.mock('@/lib/create/persistCreateReuseDraft', () => ({ persistCreateReuseDraft: mocks.persistReuse }));

const mockAsset: MobileGalleryDetail = {
  id: 'asset-1',
  workspaceId: 'ws-1',
  type: 'image',
  originalUrl: '/image.png',
  previewUrl: '/image.png',
  thumbnailUrl: null,
  favorited: false,
  trashed: false,
  userTags: [],
  autoTags: [],
  sourceJobId: null,
  sourceOutputId: null,
  prompt: 'image prompt',
  promptTemplate: null,
  resolvedPrompt: null,
  sourceImagePrompt: null,
  sourceImageResolvedPrompt: null,
  seed: 42,
  modelId: 'z-image',
  addedToGalleryAt: '2026-07-31T22:53:30Z',
};

let currentAsset: MobileGalleryDetail | null = mockAsset;

// Keep Details tests isolated from background tagging/status providers.
vi.mock('@/components/mobile/MobileTaggers', () => ({ default: () => null }));
vi.mock('@/components/mobile/gallery/MobileGalleryTagStatus', () => ({ default: () => null }));


vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mocks.push }),
}));

vi.mock('@/components/ui/toast', () => ({
  useToast: () => ({ showToast: vi.fn() }),
}));

vi.mock('@/hooks/gallery/useMobileGalleryDetails', () => ({
  useMobileGalleryDetails: () => ({
    asset: currentAsset,
    isLoading: false,
    error: null,
    refresh: vi.fn(),
    setAsset: vi.fn(),
  }),
}));

describe('LTX-2.5 explicit reuse actions', () => {
beforeEach(() => {
    vi.clearAllMocks();
    mocks.fetch.mockReset();
    window.localStorage.clear();
    window.sessionStorage.clear();
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
    });
    currentAsset = mockAsset;
  });
it.each(['image', 'video'] as const)('opens %s in LTX while keeping WAN image reuse available', async type => {
    currentAsset = { ...mockAsset, type, modelId: type === 'video' ? 'ltx25' : 'krea2-turbo' };
    const payload = { action: 'img2vid', type: 'video', modelId: 'ltx25' };
    mocks.fetch.mockResolvedValue({ ok: true, json: async () => ({ success: true, payload }) });
    render(React.createElement(MobileGalleryDetailsScreen, { assetId: 'asset-1', origin: 'carousel' }));
    if(type==='image')expect(screen.getByRole('button',{name:'To img2vid'})).toBeTruthy();
    fireEvent.click(screen.getByRole('button',{name:'Open in LTX-2.5 I2V'}));
    await waitFor(()=>expect(mocks.persistReuse).toHaveBeenCalledWith(payload));
    expect(JSON.parse(mocks.fetch.mock.calls.find(([url])=>String(url).endsWith('/reuse'))![1].body)).toEqual({action:'img2vid',targetModelId:'ltx25'});
    expect(mocks.push).toHaveBeenCalledWith('/m/create');
  });
});
