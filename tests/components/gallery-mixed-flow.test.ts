/**
 * @vitest-environment jsdom
 */
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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

const assets = [
  ...Array.from({ length: 24 }, (_, i) => ({ id: `p${i}`, mediaWidth: 720, mediaHeight: 1280 })),
  ...Array.from({ length: 8 }, (_, i) => ({ id: `l${i}`, mediaWidth: 1280, mediaHeight: 720 })),
].map((asset) => ({
  ...asset, workspaceId: 'ws-1', type: 'video', originalUrl: `/${asset.id}.mp4`,
  previewUrl: `/${asset.id}.mp4`, thumbnailUrl: `/${asset.id}.png`, addedToGalleryAt: '2026-11-28T19:00:00Z',
}));

function saveMixedSettings() {
  window.localStorage.setItem('engui.gallery.carousel.settings.ws-1', JSON.stringify({
    flowMode: true,
    flow: { activeProfileId: 'default', profiles: { default: {
      id: 'default', name: 'Default', layoutMode: 'mixed', orderMode: 'order',
      portraitCycles: 1, landscapeCycles: 1, slotActivationSeconds: 3,
    } } },
  }));
}

describe('desktop Mixed Flow integration', () => {
  let resize: () => void;
  let width: number;
  beforeEach(() => {
    window.localStorage.clear();
    saveMixedSettings();
    width = 1280;
    window.ResizeObserver = class {
      private callback: () => void;
      constructor(callback: () => void) { this.callback = callback; }
      observe(element: Element) {
        if (element.getAttribute('data-testid') === 'gallery-video-carousel') resize = this.callback;
      }
      disconnect() {}
      unobserve() {}
    } as typeof ResizeObserver;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({
      x: 0, y: 0, width, height: 720, top: 0, right: width, bottom: 720, left: 0, toJSON: () => ({}),
    } as DOMRect));
    window.requestAnimationFrame = (callback: FrameRequestCallback) => window.setTimeout(() => callback(performance.now()), 16);
    window.cancelAnimationFrame = (id: number) => window.clearTimeout(id);
    HTMLMediaElement.prototype.play = vi.fn(() => Promise.resolve());
    HTMLMediaElement.prototype.pause = vi.fn();
    HTMLMediaElement.prototype.load = vi.fn();
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => makeCarouselWindowResponse(assets, 0) })));
  });
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  it('uses four independent cells, retains neighboring media, restores previous frames and resizes locally', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0).mockReturnValueOnce(0).mockReturnValueOnce(0.9).mockReturnValueOnce(0).mockReturnValueOnce(0.9);
    render(React.createElement(GalleryVideoCarousel, { workspaceId: 'ws-1' }));
    const stage = screen.getByTestId('gallery-video-carousel');
    await waitFor(() => expect(stage.querySelectorAll('video')).toHaveLength(8));
    const portrait = stage.querySelector('video[src="/p1.mp4"]') as HTMLVideoElement;
    const landscape = stage.querySelector('video[src="/l0.mp4"]') as HTMLVideoElement;
    expect(portrait.parentElement!.style.width).toBe(`${640 / 3}px`);
    expect(portrait.parentElement!.style.height).toBe('360px');
    expect(landscape.parentElement!.style.width).toBe('640px');
    expect(landscape.parentElement!.style.transform).toBe('translate3d(640px, 360px, 0)');

    fireEvent.click(screen.getByLabelText('Next Flow item'));
    expect(stage.querySelector('video[src="/p1.mp4"]')).toBe(portrait);
    expect(stage.querySelectorAll('[data-flow-cell="0"]')).toHaveLength(3);
    expect(stage.querySelectorAll('[data-flow-cell="1"]')).toHaveLength(3);
    expect(stage.querySelector('[data-flow-cell="1"]')?.getAttribute('data-flow-orientation')).toBe('portrait');
    expect(landscape.hasAttribute('src')).toBe(false);
    const advancedUrls = [...stage.querySelectorAll('video')].map((video) => video.getAttribute('src'));
    fireEvent.click(screen.getByLabelText('Previous Flow item'));
    expect(stage.querySelectorAll('video')).toHaveLength(8);
    expect(stage.querySelector('video[src="/p1.mp4"]')).toBe(portrait);
    expect(stage.querySelector('video[src="/l0.mp4"]')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Next Flow item'));
    expect([...stage.querySelectorAll('video')].map((video) => video.getAttribute('src'))).toEqual(advancedUrls);
    act(() => { width = 1920; resize(); });
    expect(portrait.parentElement!.style.width).toBe('320px');
    expect(portrait.parentElement!.style.height).toBe('360px');
    expect(stage.querySelector('video[src="/p1.mp4"]')).toBe(portrait);
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
  });

  it('persists the layout selector and keeps a mobile caller on Classic without changing its preference', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const view = render(React.createElement(GalleryVideoCarousel, { workspaceId: 'ws-1' }));
    const stage = screen.getByTestId('gallery-video-carousel');
    await waitFor(() => expect(stage.querySelectorAll('[data-flow-cell]')).toHaveLength(12));
    fireEvent.click(screen.getByLabelText('Flow settings'));
    fireEvent.click(screen.getByRole('button', { name: 'Classic', exact: true }));
    await waitFor(() => expect(stage.querySelectorAll('video')).toHaveLength(1));
    expect(stage.querySelector('[data-flow-cell]')).toBeNull();
    expect(JSON.parse(window.localStorage.getItem('engui.gallery.carousel.settings.ws-1')!).flow.profiles.default.layoutMode).toBe('classic');
    fireEvent.click(screen.getByRole('button', { name: 'Mixed', exact: true }));
    await waitFor(() => expect(stage.querySelectorAll('[data-flow-cell]')).toHaveLength(12));
    view.unmount();
    render(React.createElement(GalleryVideoCarousel, { workspaceId: 'ws-1', showControls: false, allowMixedFlow: false }));
    await waitFor(() => expect(screen.getByTestId('gallery-video-carousel').querySelectorAll('video')).toHaveLength(1));
    expect(screen.getByTestId('gallery-video-carousel').querySelector('[data-flow-cell]')).toBeNull();
    expect(JSON.parse(window.localStorage.getItem('engui.gallery.carousel.settings.ws-1')!).flow.profiles.default.layoutMode).toBe('mixed');
  });

  it('holds full portrait groups for 4x, then rotates left-center-right at 1x while pause stops rotation only', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => makeCarouselWindowResponse([assets[0]], 0) })));
    render(React.createElement(GalleryVideoCarousel, { workspaceId: 'ws-1' }));
    const stage = screen.getByTestId('gallery-video-carousel');
    await waitFor(() => expect(stage.querySelectorAll('video')).toHaveLength(12));
    const originals = [...stage.querySelectorAll('[data-flow-cell="0"] video')];
    fireEvent.click(stage);
    vi.useFakeTimers();
    await act(async () => { await vi.advanceTimersByTimeAsync(15000); });
    expect([...stage.querySelectorAll('[data-flow-cell="0"] video')]).toEqual(originals);
    fireEvent.click(stage);
    await act(async () => { await vi.advanceTimersByTimeAsync(11999); });
    expect([...stage.querySelectorAll('[data-flow-cell="0"] video')]).toEqual(originals);
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    let current = [...stage.querySelectorAll('[data-flow-cell="0"] video')];
    expect(current[0]).not.toBe(originals[0]);
    expect(current[1]).toBe(originals[1]);
    expect(current[2]).toBe(originals[2]);
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    current = [...stage.querySelectorAll('[data-flow-cell="0"] video')];
    expect(current[1]).not.toBe(originals[1]);
    expect(current[2]).toBe(originals[2]);
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    expect(stage.querySelectorAll('[data-flow-cell="0"] video')[2]).not.toBe(originals[2]);
    fireEvent.click(stage);
    const video = stage.querySelector('video')!;
    video.currentTime = 10;
    fireEvent.ended(video);
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(video.currentTime).toBe(0);
    await act(async () => { await vi.advanceTimersByTimeAsync(15000); });
    expect(stage.querySelector('video')).toBe(video);
  });

  it('keeps landscapes playing for 4x even while portrait slots rotate at 1x', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.9).mockReturnValueOnce(0).mockReturnValueOnce(0.9).mockReturnValueOnce(0).mockReturnValueOnce(0.9);
    render(React.createElement(GalleryVideoCarousel, { workspaceId: 'ws-1' }));
    const stage = screen.getByTestId('gallery-video-carousel');
    await waitFor(() => expect(stage.querySelectorAll('video')).toHaveLength(8));
    fireEvent.click(stage);
    vi.useFakeTimers();
    fireEvent.click(stage);
    const first = stage.querySelector('[data-flow-cell="1"] video');
    await act(async () => { await vi.advanceTimersByTimeAsync(11999); });
    expect(stage.querySelector('[data-flow-cell="1"] video')).toBe(first);
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    const second = stage.querySelector('[data-flow-cell="1"] video');
    expect(second).not.toBe(first);
    const portraitCenter = stage.querySelector('[data-flow-cell="0"][data-flow-slot="1"] video');
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    expect(stage.querySelector('[data-flow-cell="0"][data-flow-slot="1"] video')).not.toBe(portraitCenter);
    expect(stage.querySelector('[data-flow-cell="1"] video')).toBe(second);
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    await act(async () => { await vi.advanceTimersByTimeAsync(2999); });
    expect(stage.querySelector('[data-flow-cell="1"] video')).toBe(second);
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(stage.querySelector('[data-flow-cell="1"] video')).not.toBe(second);
  });
});
