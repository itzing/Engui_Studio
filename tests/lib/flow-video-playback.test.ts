/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ownFlowVideoPlayback } from '@/lib/media/flowVideoPlayback';
const play=vi.hoisted(()=>vi.fn());
vi.mock('@/lib/media/videoLifecycle',()=>({canRequestVideoPlayback:()=>true,requestVideoPlayback:(video: HTMLVideoElement)=>play(video)}));
let video: HTMLVideoElement; let dispose:()=>void;
beforeEach(()=>{vi.useFakeTimers();video=document.createElement('video');video.src='/synthetic.mp4';document.body.append(video);Object.defineProperty(video,'paused',{configurable:true,value:true});play.mockReset();Object.defineProperty(document,'visibilityState',{configurable:true,value:'visible'});});
afterEach(()=>{dispose?.();video.remove();vi.useRealTimers();vi.restoreAllMocks();});
function start(){const sound={muteForAutoplay:vi.fn(()=>{video.muted=true;return true;}),restoreOnGesture:vi.fn(()=>true)};dispose=ownFlowVideoPlayback(video,sound);return sound;}
describe('bounded Flow recovery',()=>{
 it('limits persistent failures to five attempts, does not mute decode failures, and accepts a later gesture',async()=>{
  play.mockRejectedValue(new DOMException('Decode','NotSupportedError'));const sound=start();
  await vi.advanceTimersByTimeAsync(15000);expect(play).toHaveBeenCalledTimes(5);expect(sound.muteForAutoplay).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(15000);expect(play).toHaveBeenCalledTimes(5);
  document.dispatchEvent(new Event('pointerup'));expect(play).toHaveBeenCalledTimes(6);
 });
 it('only falls back to mute on an audible policy denial and never reloads or seeks',async()=>{
  play.mockRejectedValueOnce(new DOMException('Denied','NotAllowedError')).mockImplementation(()=>{Object.defineProperty(video,'paused',{configurable:true,value:false});return Promise.resolve();});
  const load=vi.spyOn(video,'load');video.currentTime=2.5;const sound=start();await vi.advanceTimersByTimeAsync(200);
  expect(sound.muteForAutoplay).toHaveBeenCalledOnce();expect(play).toHaveBeenCalledTimes(2);expect(video.currentTime).toBe(2.5);expect(load).not.toHaveBeenCalled();
 });
 it('cancels scheduled work on disposal and ignores a late rejected request',async()=>{
  let reject!:(error:unknown)=>void;play.mockImplementation(()=>new Promise((_resolve,r)=>{reject=r}));const sound=start();dispose();reject(new DOMException('Denied','NotAllowedError'));await vi.advanceTimersByTimeAsync(15000);expect(play).toHaveBeenCalledOnce();expect(sound.muteForAutoplay).not.toHaveBeenCalled();
 });
 it('never retries hidden, ended or detached media; recovers on visible return',async()=>{
  play.mockRejectedValue(new DOMException('Interrupted','AbortError'));start();
  Object.defineProperty(document,'visibilityState',{configurable:true,value:'hidden'});document.dispatchEvent(new Event('visibilitychange'));await vi.advanceTimersByTimeAsync(15000);expect(play).toHaveBeenCalledOnce();
  Object.defineProperty(document,'visibilityState',{configurable:true,value:'visible'});document.dispatchEvent(new Event('visibilitychange'));await vi.advanceTimersByTimeAsync(1);expect(play).toHaveBeenCalledTimes(2);
  Object.defineProperty(video,'ended',{configurable:true,value:true});await vi.advanceTimersByTimeAsync(15000);expect(play).toHaveBeenCalledTimes(2);
  video.remove();document.dispatchEvent(new Event('pointerup'));await vi.advanceTimersByTimeAsync(15000);expect(play).toHaveBeenCalledTimes(2);
 });
});
