/** @vitest-environment jsdom */
import React from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ManagedVideo } from '@/components/media/ManagedVideo';
import { MOBILE_VIDEO_SOUND_KEY, setMobileVideoSound } from '@/lib/media/mobileVideoSound';

const play = vi.fn(function (this: HTMLVideoElement) {
  Object.defineProperty(this, 'paused', { configurable: true, value: false });
  return Promise.resolve();
});
const pause = vi.fn(function (this: HTMLVideoElement) {
  Object.defineProperty(this, 'paused', { configurable: true, value: true });
});
const load = vi.fn();
const reset = (value: string | null = null) => act(() => {
  if (value) localStorage.setItem(MOBILE_VIDEO_SOUND_KEY, value);
  else localStorage.removeItem(MOBILE_VIDEO_SOUND_KEY);
  window.dispatchEvent(new StorageEvent('storage', { key: MOBILE_VIDEO_SOUND_KEY, newValue: value }));
});
beforeEach(() => {
  reset(); vi.clearAllMocks();
  Object.defineProperty(HTMLMediaElement.prototype, 'play', { configurable: true, value: play });
  Object.defineProperty(HTMLMediaElement.prototype, 'pause', { configurable: true, value: pause });
  Object.defineProperty(HTMLMediaElement.prototype, 'load', { configurable: true, value: load });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
const player = (id: string, modelId: string, mobileSound = true) => React.createElement(ManagedVideo, { key: id, src: `/${id}.mp4`, modelId, mobileSound, muted: true, 'data-testid': id } as React.ComponentProps<typeof ManagedVideo>);

describe('shared Mobile video sound', () => {
  it('defaults LTX on without writing an override; Desktop is not enrolled', () => {
    const view = render(React.createElement('div', null, player('ltx', 'ltx25'), player('wan', 'wan22'), player('desktop', 'ltx25', false)));
    const videos = view.container.querySelectorAll('video');
    expect([...videos].map(v => v.muted)).toEqual([false, true, true]);
    for (const v of videos) fireEvent.volumeChange(v);
    expect(localStorage.getItem(MOBILE_VIDEO_SOUND_KEY)).toBeNull();
    act(() => setMobileVideoSound(true));
    expect([...videos].map(v => v.muted)).toEqual([false, false, true]);
    act(() => setMobileVideoSound(false));
    expect([...videos].map(v => v.muted)).toEqual([true, true, true]);
  });

  it('updates all existing players synchronously, preserves position and pause, and applies to newly mounted players', () => {
    const view = render(React.createElement('div', null, player('a', 'ltx25'), player('b', 'wan22')));
    const [a,b] = [...view.container.querySelectorAll('video')];
    a.currentTime = 3; b.currentTime = 8; a.pause(); b.pause(); load.mockClear(); play.mockClear();
    act(() => setMobileVideoSound(false));
    expect(a.muted && b.muted).toBe(true);
    act(() => setMobileVideoSound(true));
    expect(a.muted || b.muted).toBe(false);
    expect([a.currentTime,b.currentTime]).toEqual([3,8]);
    expect(a.paused && b.paused).toBe(true); expect(play).not.toHaveBeenCalled(); expect(load).not.toHaveBeenCalled();
    view.rerender(React.createElement('div', null, player('a','ltx25'), player('b','wan22'), player('c','wan22')));
    expect(view.container.querySelectorAll('video')[2].muted).toBe(false);
    expect(localStorage.getItem(MOBILE_VIDEO_SOUND_KEY)).toBe('on');
    view.unmount();
    const reopened = render(player('new','wan22'));
    expect(reopened.container.querySelector('video')!.muted).toBe(false);
  });

  it('native mute and zero-volume controls update the global preference without feedback from our own writes', () => {
    const view = render(React.createElement('div', null, player('a','ltx25'), player('b','wan22')));
    const [a,b] = [...view.container.querySelectorAll('video')];
    a.muted=true; fireEvent.volumeChange(a); expect(b.muted).toBe(true);
    b.muted=false; fireEvent.volumeChange(b); expect(a.muted).toBe(false);
    a.volume=0; fireEvent.volumeChange(a); expect(b.muted).toBe(true);
    act(() => setMobileVideoSound(true)); expect(a.volume).toBe(1); expect(a.muted || b.muted).toBe(false);
    fireEvent.volumeChange(a); fireEvent.volumeChange(b);
    expect(localStorage.getItem(MOBILE_VIDEO_SOUND_KEY)).toBe('on');
  });

  it('keeps manual off for LTX after remount and handles storage changes from another tab', () => {
    reset('off');
    const view=render(player('a','ltx25')); const video=view.container.querySelector('video')!;
    expect(video.muted).toBe(true);
    reset('on'); expect(video.muted).toBe(false);
    reset('off'); expect(video.muted).toBe(true);
    view.unmount();
    expect(render(player('b','ltx25')).container.querySelector('video')!.muted).toBe(true);
  });

  it('source model changes use defaults until a user chooses, without leaking a default into storage', () => {
    const view=render(player('a','ltx25')); const video=view.container.querySelector('video')!;
    view.rerender(player('a','wan22')); expect(video.muted).toBe(true); fireEvent.volumeChange(video);
    view.rerender(player('a','ltx25')); expect(video.muted).toBe(false); fireEvent.volumeChange(video);
    expect(localStorage.getItem(MOBILE_VIDEO_SOUND_KEY)).toBeNull();
  });

  it('retains the in-memory preference when storage is blocked', () => {
    vi.spyOn(Storage.prototype,'setItem').mockImplementation(() => { throw new DOMException('Blocked','SecurityError'); });
    const view=render(player('a','ltx25')); const video=view.container.querySelector('video')!;
    expect(() => act(() => setMobileVideoSound(false))).not.toThrow(); expect(video.muted).toBe(true);
    expect(() => act(() => setMobileVideoSound(true))).not.toThrow(); expect(video.muted).toBe(false);
  });

  it('keeps sound enabled after an audible-autoplay rejection and allows a user play retry', async () => {
    play.mockRejectedValueOnce(new DOMException('Gesture required','NotAllowedError'));
    const view=render(React.createElement(ManagedVideo,{src:'/ltx.mp4',mobileSound:true,modelId:'ltx25',autoPlay:true,controls:true}));
    const video=view.container.querySelector('video')!;
    await act(async () => { await Promise.resolve(); });
    expect(video.muted).toBe(false); expect(localStorage.getItem(MOBILE_VIDEO_SOUND_KEY)).toBeNull();
    await act(async () => { await video.play(); });
    expect(video.muted).toBe(false); expect(play).toHaveBeenCalledTimes(2);
  });
});
