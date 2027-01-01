'use client';

import React, { useCallback, useRef } from 'react';
import { ManagedVideo, type ManagedVideoProps } from './ManagedVideo';
import { ownFlowVideoPlayback } from '@/lib/media/flowVideoPlayback';
import { muteMobileVideoForAutoplay, restoreMobileVideoAutoplaySound } from '@/lib/media/mobileVideoSound';

/** Stable ownership plus bounded automatic recovery, only for continuously playing Flow slots. */
export function FlowVideo({ onElement, ...props }: ManagedVideoProps) {
  const latest = useRef(onElement);
  latest.current = onElement;
  const dispose = useRef<(() => void) | null>(null);
  const attach = useCallback((video: HTMLVideoElement | null) => {
    dispose.current?.();
    dispose.current = video ? ownFlowVideoPlayback(video, {
      muteForAutoplay: () => muteMobileVideoForAutoplay(video),
      restoreOnGesture: () => restoreMobileVideoAutoplaySound(video),
    }) : null;
    latest.current?.(video);
  }, []);
  return <ManagedVideo {...props} onElement={attach} />;
}
