/**
 * @vitest-environment jsdom
 */
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockShareGalleryAsset = vi.hoisted(() => vi.fn().mockResolvedValue('file'));
const mockLightboxProps = vi.hoisted(() => vi.fn());

type MockLightboxProps = {
  open?: boolean;
  index?: number;
  slides?: Array<unknown>;
  carousel?: {
    preload?: number;
  };
  render?: {
    controls?: () => React.ReactNode;
    slide?: (args: { slide: unknown }) => React.ReactNode;
    slideContainer?: (args: { children: React.ReactNode }) => React.ReactElement;
  };
};

vi.mock('yet-another-react-lightbox', async () => {
  const ReactModule = await vi.importActual<typeof import('react')>('react');
  const ReactActual = ReactModule.default;

  return {
    default: (props: MockLightboxProps) => {
      if (!props.open) return null;
      mockLightboxProps(props);

      const currentSlide = props.slides?.[props.index ?? 0] || {};
      const slide = props.render?.slide?.({ slide: currentSlide }) || ReactActual.createElement('div', null, 'slide');
      const wrappedSlide = props.render?.slideContainer?.({ children: slide }) || slide;
      const swipeSurface = ReactActual.isValidElement(wrappedSlide)
        ? ReactActual.cloneElement(wrappedSlide as React.ReactElement<Record<string, unknown>>, { 'data-testid': 'swipe-surface' })
        : wrappedSlide;

      return ReactActual.createElement(
        'div',
        { 'data-testid': 'mock-lightbox' },
        swipeSurface,
        props.render?.controls?.(),
      );
    },
  };
});

vi.mock('yet-another-react-lightbox/plugins/zoom', () => ({
  default: vi.fn(),
}));

vi.mock('@/components/ui/toast', () => ({
  useToast: () => ({ showToast: vi.fn() }),
}));

vi.mock('@/lib/galleryShare', () => ({
  shareGalleryAsset: mockShareGalleryAsset,
}));

import { GalleryFullscreenViewer } from '@/components/workspace/GalleryFullscreenViewer';

const items = [
  { id: 'asset-1', url: '/asset-1.jpg', type: 'image' as const },
  { id: 'asset-2', url: '/asset-2.jpg', type: 'image' as const },
  { id: 'asset-3', url: '/asset-3.jpg', type: 'image' as const },
];

describe('GalleryFullscreenViewer touch swipe navigation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockShareGalleryAsset.mockResolvedValue('file');
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1024 });
    window.localStorage.clear();
    window.dispatchEvent(new StorageEvent('storage', { key: null, newValue: null }));
    Object.defineProperty(HTMLMediaElement.prototype, 'play', { configurable: true, value: vi.fn().mockResolvedValue(undefined) });
    Object.defineProperty(HTMLMediaElement.prototype, 'pause', { configurable: true, value: vi.fn() });
    Object.defineProperty(HTMLMediaElement.prototype, 'load', { configurable: true, value: vi.fn() });
  });

  it('keeps desktop-width touch swipes disabled by default', async () => {
    const onIndexChange = vi.fn();

    render(React.createElement(GalleryFullscreenViewer, {
      open: true,
      items,
      currentIndex: 1,
      onIndexChange,
      onClose: vi.fn(),
    }));

    await waitFor(() => expect(screen.getByRole('button', { name: 'Previous image' })).toBeTruthy());

    const swipeSurface = screen.getByTestId('swipe-surface');
    fireEvent.touchStart(swipeSurface, { touches: [{ clientX: 500, clientY: 200 }] });
    fireEvent.touchEnd(swipeSurface, { changedTouches: [{ clientX: 420, clientY: 202 }] });

    expect(onIndexChange).not.toHaveBeenCalled();
  });

  it('uses the iPad opt-in to navigate desktop-width viewers with left and right swipes', async () => {
    const onIndexChange = vi.fn();

    render(React.createElement(GalleryFullscreenViewer, {
      open: true,
      items,
      currentIndex: 1,
      onIndexChange,
      onClose: vi.fn(),
      enableTouchSwipeNavigation: true,
    }));

    await waitFor(() => expect(screen.getByRole('button', { name: 'Next image' })).toBeTruthy());

    const swipeSurface = screen.getByTestId('swipe-surface');
    fireEvent.touchStart(swipeSurface, { touches: [{ clientX: 500, clientY: 200 }] });
    fireEvent.touchEnd(swipeSurface, { changedTouches: [{ clientX: 420, clientY: 202 }] });
    fireEvent.touchStart(swipeSurface, { touches: [{ clientX: 500, clientY: 200 }] });
    fireEvent.touchEnd(swipeSurface, { changedTouches: [{ clientX: 560, clientY: 198 }] });

    expect(onIndexChange).toHaveBeenNthCalledWith(1, 2);
    expect(onIndexChange).toHaveBeenNthCalledWith(2, 0);
  });

  it('autoplays looped active videos without native controls until the video is tapped', async () => {
    const videoItems = [
      { id: 'asset-1', url: '/asset-1.jpg', type: 'image' as const },
      { id: 'asset-2', url: '/asset-2.mp4', posterUrl: '/asset-2.jpg', type: 'video' as const },
    ];

    render(React.createElement(GalleryFullscreenViewer, {
      open: true,
      items: videoItems,
      currentIndex: 1,
      onIndexChange: vi.fn(),
      onClose: vi.fn(),
    }));

    const video = await screen.findByTestId('gallery-fullscreen-video');

    expect(video.getAttribute('src')).toBe('/asset-2.mp4');
    expect(video.getAttribute('poster')).toBe('/asset-2.jpg');
    expect(video.hasAttribute('autoplay')).toBe(true);
    expect(video.hasAttribute('loop')).toBe(true);
    expect(video.hasAttribute('playsinline')).toBe(true);
    expect((video as HTMLVideoElement).muted).toBe(true);
    expect(video.hasAttribute('controls')).toBe(false);

    fireEvent.click(video.parentElement as HTMLElement);

    await waitFor(() => expect(video.hasAttribute('controls')).toBe(true));
  });

  it('uses poster-only inactive video slides and disables adjacent preload on mobile', async () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 390 });
    const videoItems = [
      { id: 'asset-1', url: '/asset-1.mp4', posterUrl: '/asset-1.jpg', type: 'video' as const },
      { id: 'asset-2', url: '/asset-2.mp4', posterUrl: '/asset-2.jpg', type: 'video' as const },
    ];

    render(React.createElement(GalleryFullscreenViewer, {
      open: true,
      items: videoItems,
      currentIndex: 1,
      onIndexChange: vi.fn(),
      onClose: vi.fn(),
    }));

    const activeVideo = await screen.findByTestId('gallery-fullscreen-video');
    expect(activeVideo.getAttribute('src')).toBe('/asset-2.mp4');
    expect(activeVideo.getAttribute('preload')).toBe('auto');

    await waitFor(() => {
      const latestProps = mockLightboxProps.mock.calls[mockLightboxProps.mock.calls.length - 1]?.[0] as MockLightboxProps | undefined;
      expect(latestProps?.carousel?.preload).toBe(0);
    });
    const latestProps = mockLightboxProps.mock.calls[mockLightboxProps.mock.calls.length - 1]?.[0] as MockLightboxProps;
    const inactiveSlide = latestProps.render?.slide?.({ slide: latestProps.slides?.[0] });
    const inactiveRender = render(React.createElement(React.Fragment, null, inactiveSlide));

    expect(inactiveRender.container.querySelector('video')).toBeNull();
    expect(inactiveRender.container.querySelector('img[src="/asset-1.jpg"]')).toBeTruthy();
  });

  it('shows Share for image and video slides and shares the current item URL', async () => {
    render(React.createElement(GalleryFullscreenViewer, {
      open: true,
      items,
      currentIndex: 1,
      onIndexChange: vi.fn(),
      onClose: vi.fn(),
      onToggleFavorite: vi.fn(),
    }));

    const shareButton = await screen.findByRole('button', { name: 'Share gallery item' });
    fireEvent.click(shareButton);

    await waitFor(() => expect(mockShareGalleryAsset).toHaveBeenCalledWith({
      id: 'asset-2',
      type: 'image',
      originalUrl: '/asset-2.jpg',
      title: 'Gallery Asset',
    }));
  });

  it('does not show Share for audio slides', async () => {
    render(React.createElement(GalleryFullscreenViewer, {
      open: true,
      items: [{ id: 'audio-1', url: '/audio.mp3', type: 'audio' as const }],
      currentIndex: 0,
      onIndexChange: vi.fn(),
      onClose: vi.fn(),
      onToggleFavorite: vi.fn(),
    }));

    await waitFor(() => expect(screen.queryByRole('button', { name: 'Share gallery item' })).toBeNull());
  });
  it('retains one mobile player across many videos and an intervening image', async () => {
    const mixed = [{ id: 'a', url: '/a.mp4', type: 'video' as const }, { id: 'b', url: '/b.mp4', type: 'video' as const }, { id: 'c', url: '/c.jpg', type: 'image' as const }];
    const props = { open: true, manageVideoLifecycle: true, items: mixed, onIndexChange: vi.fn(), onClose: vi.fn() };
    const view = render(React.createElement(GalleryFullscreenViewer, { ...props, currentIndex: 0 }));
    const player = await screen.findByTestId('gallery-fullscreen-video');
    for (let index = 0; index < 30; index++) {
      const currentIndex = index % 3;
      view.rerender(React.createElement(GalleryFullscreenViewer, { ...props, currentIndex }));
      expect(screen.getByTestId('gallery-fullscreen-video')).toBe(player);
      expect(player.getAttribute('src')).toBe(currentIndex === 2 ? null : mixed[currentIndex].url);
      expect(view.container.querySelectorAll('video')).toHaveLength(1);
    }
    view.unmount();
    expect(player.getAttribute('src')).toBeNull();
  });


  it.each([390, 1024])('lets Mobile users enable sound without replacing or seeking the player at width %s', async (width) => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: width });
    const videoItems = [{ id: 'audio-video', url: '/audio-video.mp4', type: 'video' as const }];
    render(React.createElement(GalleryFullscreenViewer, {
      open: true, manageVideoLifecycle: true, items: videoItems, currentIndex: 0,
      onIndexChange: vi.fn(), onClose: vi.fn(),
    }));
    const video = await screen.findByTestId('gallery-fullscreen-video') as HTMLVideoElement;
    await waitFor(() => expect(video.getAttribute('src')).toBe('/audio-video.mp4'));
    video.currentTime = 12;
    expect(video.muted).toBe(true);
    const loadCalls = vi.mocked(video.load).mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Unmute video' }));
    expect(video.muted).toBe(false);
    expect(video.currentTime).toBe(12);
    expect(screen.getByTestId('gallery-fullscreen-video')).toBe(video);
    expect(vi.mocked(video.load).mock.calls).toHaveLength(loadCalls);
    fireEvent.click(screen.getByRole('button', { name: 'Mute video' }));
    expect(video.muted).toBe(true);
  });

  it('keeps the common sound choice across Mobile source changes and reopening', async () => {
    const videoItems = [
      { id: 'a', url: '/a.mp4', type: 'video' as const },
      { id: 'b', url: '/b.mp4', type: 'video' as const },
      { id: 'c', url: '/c.jpg', type: 'image' as const },
    ];
    const props = { open: true, manageVideoLifecycle: true, items: videoItems, currentIndex: 0, onIndexChange: vi.fn(), onClose: vi.fn() };
    const view = render(React.createElement(GalleryFullscreenViewer, props));
    const video = await screen.findByTestId('gallery-fullscreen-video') as HTMLVideoElement;
    fireEvent.click(screen.getByRole('button', { name: 'Unmute video' }));
    view.rerender(React.createElement(GalleryFullscreenViewer, { ...props, currentIndex: 2 }));
    expect(screen.queryByRole('button', { name: /^(Unmute|Mute) video$/ })).toBeNull();
    view.rerender(React.createElement(GalleryFullscreenViewer, { ...props, currentIndex: 1 }));
    expect(screen.getByTestId('gallery-fullscreen-video')).toBe(video);
    expect(video.muted).toBe(false);
    expect(screen.getByRole('button', { name: 'Mute video' })).toBeTruthy();
    view.rerender(React.createElement(GalleryFullscreenViewer, { ...props, open: false }));
    view.rerender(React.createElement(GalleryFullscreenViewer, props));
    expect((await screen.findByTestId('gallery-fullscreen-video') as HTMLVideoElement).muted).toBe(false);
    expect(screen.getByRole('button', { name: 'Mute video' })).toBeTruthy();
  });

  it('synchronizes the sound button with native controls and restores zero volume without resuming a user-paused video', async () => {
    render(React.createElement(GalleryFullscreenViewer, {
      open: true, manageVideoLifecycle: true, items: [{ id: 'a', url: '/a.mp4', type: 'video' as const }], currentIndex: 0,
      onIndexChange: vi.fn(), onClose: vi.fn(),
    }));
    const video = await screen.findByTestId('gallery-fullscreen-video') as HTMLVideoElement;
    await waitFor(() => expect(video.getAttribute('src')).toBe('/a.mp4'));
    act(() => { video.muted = false; fireEvent.volumeChange(video); });
    expect(screen.getByRole('button', { name: 'Mute video' })).toBeTruthy();
    act(() => { video.volume = 0; fireEvent.volumeChange(video); });
    expect(screen.getByRole('button', { name: 'Unmute video' })).toBeTruthy();
    expect(video.muted).toBe(true);
    Object.defineProperty(video, 'paused', { configurable: true, value: true });
    const playCalls = vi.mocked(video.play).mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Unmute video' }));
    expect(video.volume).toBe(1);
    expect(video.muted).toBe(false);
    expect(vi.mocked(video.play).mock.calls).toHaveLength(playCalls);
    act(() => { video.muted = true; fireEvent.volumeChange(video); });
    expect(screen.getByRole('button', { name: 'Unmute video' })).toBeTruthy();
  });

  it('requests playback in the same gesture if a playing Mobile video pauses when unmuted', async () => {
    render(React.createElement(GalleryFullscreenViewer, {
      open: true, manageVideoLifecycle: true, items: [{ id: 'a', url: '/a.mp4', type: 'video' as const }], currentIndex: 0,
      onIndexChange: vi.fn(), onClose: vi.fn(),
    }));
    const video = await screen.findByTestId('gallery-fullscreen-video') as HTMLVideoElement;
    await waitFor(() => expect(video.getAttribute('src')).toBe('/a.mp4'));
    await Promise.resolve(); await Promise.resolve();
    let paused = false, muted = true;
    Object.defineProperty(video, 'paused', { configurable: true, get: () => paused });
    Object.defineProperty(video, 'muted', { configurable: true, get: () => muted, set: value => { if (muted && !value) paused = true; muted = value; } });
    const play = vi.fn().mockImplementation(() => { expect(video.muted).toBe(false); paused = false; return Promise.resolve(); });
    Object.defineProperty(video, 'play', { configurable: true, value: play });
    fireEvent.click(screen.getByRole('button', { name: 'Unmute video' }));
    expect(play).toHaveBeenCalledOnce();
    expect(video.paused).toBe(false);
  });

  it.each([390, 1024])('defaults LTX to audible and applies a manual choice across models at width %s', async (width) => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: width });
    const props = { open: true, manageVideoLifecycle: true, items: [
      { id: 'ltx', url: '/ltx.mp4', type: 'video' as const, modelId: 'ltx25' },
      { id: 'wan', url: '/wan.mp4', type: 'video' as const, modelId: 'wan22' },
    ], currentIndex: 0, onIndexChange: vi.fn(), onClose: vi.fn() };
    const view = render(React.createElement(GalleryFullscreenViewer, props));
    const video = await screen.findByTestId('gallery-fullscreen-video') as HTMLVideoElement;
    expect(video.muted).toBe(false);
    expect(localStorage.getItem('engui.mobile.videoSound.v1')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Mute video' }));
    view.rerender(React.createElement(GalleryFullscreenViewer, { ...props, currentIndex: 1 }));
    expect(video.muted).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Unmute video' }));
    expect(video.muted).toBe(false);
    view.rerender(React.createElement(GalleryFullscreenViewer, props));
    expect(video.muted).toBe(false);
    expect(localStorage.getItem('engui.mobile.videoSound.v1')).toBe('on');
  });

  it('leaves the Desktop player and its existing native sound controls unchanged', async () => {
    render(React.createElement(GalleryFullscreenViewer, {
      open: true, items: [{ id: 'a', url: '/a.mp4', type: 'video' as const }], currentIndex: 0,
      onIndexChange: vi.fn(), onClose: vi.fn(),
    }));
    const video = await screen.findByTestId('gallery-fullscreen-video') as HTMLVideoElement;
    expect(video.muted).toBe(true);
    expect(screen.queryByRole('button', { name: /^(Unmute|Mute) video$/ })).toBeNull();
    fireEvent.click(video.parentElement!);
    expect(video.controls).toBe(true);
  });

});
