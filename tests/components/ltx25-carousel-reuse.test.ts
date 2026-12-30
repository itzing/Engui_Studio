/**
 * @vitest-environment jsdom
 */
import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { GalleryVideoCarousel } from '@/components/workspace/GalleryVideoCarousel';

const pushMock = vi.hoisted(() => vi.fn());
const persistCreateReuseDraftMock = vi.hoisted(() => vi.fn());
const shareGalleryAssetMock = vi.hoisted(() => vi.fn(async () => 'url'));

vi.mock('@/lib/workspaces/client', () => ({
  workspaceFetch: (...args: Parameters<typeof fetch>) => globalThis.fetch(...args),
}));

vi.mock('@/lib/workspaces/useWorkspaceFetch', () => ({
  useWorkspaceFetch: () => globalThis.fetch,
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock }),
}));

vi.mock('@/lib/create/persistCreateReuseDraft', () => ({
  persistCreateReuseDraft: persistCreateReuseDraftMock,
}));

vi.mock('@/lib/galleryShare', () => ({
  shareGalleryAsset: shareGalleryAssetMock,
}));

function makeCarouselWindowResponse(assets: any[], currentIndex: number) {
  const toFeedItem = (asset: any) => asset.type === 'image'
    ? { kind: 'images', id: asset.id, images: [asset], aspectRatio: asset.mediaWidth / asset.mediaHeight }
    : { kind: 'video', id: asset.id, asset };
  return {
    success: true,
    previous: assets.slice(0, currentIndex).map(toFeedItem),
    current: assets[currentIndex] ? toFeedItem(assets[currentIndex]) : null,
    next: assets.slice(currentIndex + 1).map(toFeedItem),
    pagination: {
      totalCount: assets.length,
      anchorIndex: currentIndex,
      hasBefore: false,
      hasAfter: false,
      beforeCursor: null,
      afterCursor: null,
    },
    counts: {
      videos: assets.filter((asset) => asset.type === 'video').length,
      images: assets.filter((asset) => asset.type === 'image').length,
      total: assets.length,
    },
  };
}

describe('LTX-2.5 explicit reuse actions', () => {
beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    window.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as typeof ResizeObserver;
    window.requestAnimationFrame = (callback: FrameRequestCallback) => window.setTimeout(() => callback(performance.now()), 16);
    window.cancelAnimationFrame = (id: number) => window.clearTimeout(id);
    HTMLMediaElement.prototype.play = vi.fn(() => Promise.resolve()) as unknown as typeof HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.pause = vi.fn();
    HTMLMediaElement.prototype.load = vi.fn();
  });
it.each(['indexed'].flatMap(source => [
    { source, modelId: 'ltx25', label: 'Open in LTX-2.5 I2V', action: 'img2vid' },
    { source, modelId: 'wan22', label: 'Open in LTX-2.5 I2V', action: 'img2vid' },
  ]))('routes $source $modelId $action through explicit LTX TikTok reuse', async ({ source, modelId, label, action }) => {
    localStorage.setItem('engui.gallery.lastViewed.ws-1', 'gallery-anchor');
    localStorage.setItem('engui.gallery.lastViewed.ws-2', 'other-anchor');
    const asset = { id: 'synthetic-reuse', type: 'video', modelId, originalUrl: '/synthetic-reuse.mp4', mediaWidth: 720, mediaHeight: 1280 };
    const payload = { action, type: 'video', modelId: 'ltx25' };
    const endpoint = source === 'sequence' ? '/api/gallery/sequences/window' : '/api/mobile/tag-feed-window';
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/reuse')) {
        expect(init?.body).toBe(JSON.stringify({ action, targetModelId: 'ltx25' }));
        return { ok: true, json: async () => ({ success: true, payload }) };
      }
      expect(url.startsWith(endpoint + '?')).toBe(true);
      return { ok: true, json: async () => makeCarouselWindowResponse([asset], 0) };
    });
    vi.stubGlobal('fetch', fetchMock);
    render(React.createElement(GalleryVideoCarousel, {
      workspaceId: 'ws-1', initialTiktokMode: true, initialVideosEnabled: true, initialImagesEnabled: false,
      showControls: false, enableKeyboardControls: false, movementAxis: 'vertical',
      galleryOrderFilter: source === 'sequence' ? { indexed: true, sequenceId: 'synthetic-sequence' } : { indexed: true, query: 'blue_shape' },
    }));
    const stage = screen.getByTestId('gallery-video-carousel');
    await waitFor(() => expect(stage.querySelector('video[src="/synthetic-reuse.mp4"]')).toBeTruthy());
    fireEvent.click(stage);
    fireEvent.click(screen.getByRole('button', { name: label }));
    await waitFor(() => expect(persistCreateReuseDraftMock).toHaveBeenCalledWith(payload));
    expect(pushMock).toHaveBeenCalledWith('/m/create');
    expect(fetchMock).toHaveBeenCalledWith('/api/gallery/assets/synthetic-reuse/reuse', expect.objectContaining({ method: 'POST' }));
    expect(localStorage.getItem('engui.gallery.lastViewed.ws-1')).toBe('gallery-anchor');
    expect(localStorage.getItem('engui.gallery.lastViewed.ws-2')).toBe('other-anchor');
  });
});
