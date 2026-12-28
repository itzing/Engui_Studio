'use client';

import React, { useCallback, useLayoutEffect, useRef } from 'react';
import { ownVideoElement } from '@/lib/media/videoLifecycle';
import { createVideoPrefetch } from '@/lib/media/videoPrefetch';
import { registerMobileVideoSound } from '@/lib/media/mobileVideoSound';

export type ManagedVideoProps = Omit<React.VideoHTMLAttributes<HTMLVideoElement>, 'src'> & {
  src?: string;
  /** Opt-in only for Mobile playback surfaces; Desktop and thumbnail policies stay unchanged. */
  mobileSound?: boolean;
  modelId?: string | null;
  prefetchUrls?: readonly string[];
  prefetchScope?: string;
  onElement?: (element: HTMLVideoElement | null) => void;
};

/** Stable DOM ownership: parent callback changes must not tear down a playing video. */
export function ManagedVideo({ src, autoPlay, onElement, prefetchUrls, prefetchScope, onError, mobileSound = false, modelId, muted, ...props }: ManagedVideoProps) {
  const latest = useRef({ src, autoPlay, onElement, prefetchUrls, prefetchScope, mobileSound, modelId });
  latest.current = { src, autoPlay, onElement, prefetchUrls, prefetchScope, mobileSound, modelId };
  const elementRef = useRef<HTMLVideoElement | null>(null);
  const releaseSound = useRef<(() => void) | null>(null);
  const owner = useRef<ReturnType<typeof ownVideoElement> | null>(null);
  const prefetch = useRef<ReturnType<typeof createVideoPrefetch> | null>(null);
  const setElement = useCallback((element: HTMLVideoElement | null) => {
    releaseSound.current?.();
    releaseSound.current = null;
    elementRef.current = element;
    if (!element) {
      owner.current?.dispose();
      prefetch.current?.dispose();
      prefetch.current = null;
      owner.current = null;
      latest.current.onElement?.(null);
      return;
    }
    if (latest.current.mobileSound) releaseSound.current = registerMobileVideoSound(element, latest.current.modelId);
    owner.current = ownVideoElement(element);
    prefetch.current = createVideoPrefetch(element, owner.current);
    prefetch.current.update(latest.current);
    latest.current.onElement?.(element);
  }, []);

  useLayoutEffect(() => {
    releaseSound.current?.();
    releaseSound.current = mobileSound && elementRef.current ? registerMobileVideoSound(elementRef.current, modelId) : null;
  }, [mobileSound, modelId]);

  useLayoutEffect(() => {
    prefetch.current?.update({ src, autoPlay, prefetchUrls, prefetchScope });
  }, [src, autoPlay, prefetchUrls, prefetchScope]);

  return <video {...props} {...(!mobileSound ? { muted } : {})} data-media-source={src} ref={setElement} onError={(event) => {
    if (!prefetch.current?.fallback()) onError?.(event);
  }} />;
}
