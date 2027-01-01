import { canRequestVideoPlayback, requestVideoPlayback } from './videoLifecycle';

// Flow's pause control stops navigation, not video loops. Keep this recovery opt-in:
// ordinary viewers must continue respecting a deliberately paused video.
export function ownFlowVideoPlayback(video: HTMLVideoElement, sound: {
  muteForAutoplay: () => boolean;
  restoreOnGesture: () => boolean;
}) {
  const doc = video.ownerDocument;
  const win = doc.defaultView;
  const delays = [0, 100, 300, 1000, 2500];
  let disposed = false;
  let attempts = 0;
  let pending = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const clear = () => { if (timer !== null) clearTimeout(timer); timer = null; };
  const allowed = () => !disposed && video.isConnected && doc.visibilityState !== 'hidden'
    && !video.ended && !video.error && !!video.getAttribute('src') && canRequestVideoPlayback(video);
  const schedule = () => {
    if (!allowed() || !video.paused || pending || timer !== null || attempts >= delays.length) return;
    timer = setTimeout(() => { timer = null; attempt(); }, delays[attempts]);
  };
  const attempt = () => {
    if (!allowed() || !video.paused || pending || attempts >= delays.length) return;
    clear(); pending = true; attempts++;
    void requestVideoPlayback(video).catch((error: unknown) => {
      if (!allowed()) return;
      if (error && typeof error === 'object' && 'name' in error && error.name === 'NotAllowedError') {
        sound.muteForAutoplay();
      }
    }).finally(() => { pending = false; schedule(); });
  };
  const playing = () => { attempts = 0; clear(); };
  const visibility = () => {
    clear();
    if (doc.visibilityState !== 'hidden') { attempts = 0; schedule(); }
  };
  const gesture = () => {
    if (!allowed()) return;
    sound.restoreOnGesture();
    attempts = 0;
    attempt();
  };
  const events = ['pause', 'canplay', 'loadeddata', 'stalled'] as const;
  for (const event of events) video.addEventListener(event, schedule);
  video.addEventListener('playing', playing);
  doc.addEventListener('visibilitychange', visibility);
  doc.addEventListener('pointerup', gesture, true);
  doc.addEventListener('touchend', gesture, true);
  doc.addEventListener('keydown', gesture, true);
  win?.addEventListener('pageshow', visibility);
  attempt();
  return () => {
    disposed = true; clear();
    for (const event of events) video.removeEventListener(event, schedule);
    video.removeEventListener('playing', playing);
    doc.removeEventListener('visibilitychange', visibility);
    doc.removeEventListener('pointerup', gesture, true);
    doc.removeEventListener('touchend', gesture, true);
    doc.removeEventListener('keydown', gesture, true);
    win?.removeEventListener('pageshow', visibility);
  };
}
