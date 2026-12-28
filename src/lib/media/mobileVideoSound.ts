'use client';

import { useSyncExternalStore } from 'react';
import { requestVideoPlayback } from './videoLifecycle';

export const MOBILE_VIDEO_SOUND_KEY = 'engui.mobile.videoSound.v1';
type Preference = boolean | null;
const listeners = new Set<() => void>();
const players = new Map<HTMLVideoElement, string | null | undefined>();
let preference: Preference = null;
let initialized = false;
let applying = 0;

function decode(value: string | null): Preference {
  return value === 'on' ? true : value === 'off' ? false : null;
}

export function isLtxVideo(modelId?: string | null) {
  return /^(ltx|ltx2|ltx25|ltx[-_.]2(?:[-_.]5)?)$/i.test(modelId?.trim() || '');
}

function initialize() {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;
  try { preference = decode(window.localStorage.getItem(MOBILE_VIDEO_SOUND_KEY)); } catch { /* In-memory preference still works. */ }
  window.addEventListener('storage', (event) => {
    if (event.key !== MOBILE_VIDEO_SOUND_KEY && event.key !== null) return;
    preference = decode(event.newValue);
    synchronize(false);
  });
}

function snapshot(): Preference {
  initialize();
  return preference;
}

export function mobileVideoSoundEnabled(modelId?: string | null) {
  return snapshot() ?? isLtxVideo(modelId);
}

function apply(video: HTMLVideoElement, modelId: string | null | undefined, resume: boolean) {
  const enabled = mobileVideoSoundEnabled(modelId);
  const wasPlaying = !video.paused;
  applying++;
  try {
    if (enabled && video.volume === 0) video.volume = 1;
    video.muted = !enabled;
  } finally { applying--; }
  // Synchronous within the toggle gesture; never restart an intentionally paused video.
  if (enabled && resume && wasPlaying && video.paused) void requestVideoPlayback(video).catch(() => {});
}

function synchronize(resume: boolean) {
  for (const [video, modelId] of players) apply(video, modelId, resume);
  for (const listener of listeners) listener();
}

/** A manual choice overrides model defaults for every Mobile video, now and later. */
export function setMobileVideoSound(enabled: boolean) {
  initialize();
  preference = enabled;
  try { window.localStorage.setItem(MOBILE_VIDEO_SOUND_KEY, enabled ? 'on' : 'off'); } catch { /* Keep the in-memory choice. */ }
  synchronize(true);
}

export function registerMobileVideoSound(video: HTMLVideoElement, modelId?: string | null) {
  initialize();
  players.set(video, modelId);
  apply(video, modelId, false);
  const volumeChanged = () => {
    if (applying) return;
    const enabled = !video.muted && video.volume > 0;
    // Our own writes also emit volumechange: only a differing native-control choice is manual.
    if (enabled !== mobileVideoSoundEnabled(players.get(video))) setMobileVideoSound(enabled);
  };
  video.addEventListener('volumechange', volumeChanged);
  return () => { players.delete(video); video.removeEventListener('volumechange', volumeChanged); };
}

function subscribe(listener: () => void) {
  initialize();
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useMobileVideoSound(modelId?: string | null) {
  const selected = useSyncExternalStore(subscribe, snapshot, () => null);
  return selected ?? isLtxVideo(modelId);
}
