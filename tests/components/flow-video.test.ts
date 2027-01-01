/** @vitest-environment jsdom */
import React from 'react';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FlowVideo } from '@/components/media/FlowVideo';
import { ManagedVideo } from '@/components/media/ManagedVideo';
import { MOBILE_VIDEO_SOUND_KEY, setMobileVideoSound } from '@/lib/media/mobileVideoSound';
const states=new WeakMap<HTMLMediaElement,boolean>();
let deny=false;
const play=vi.fn(function(this:HTMLMediaElement){if(deny&&!this.muted)return Promise.reject(new DOMException('Gesture required','NotAllowedError'));states.set(this,false);this.dispatchEvent(new Event('playing'));return Promise.resolve();});
beforeEach(()=>{
 deny=false;localStorage.clear();window.dispatchEvent(new StorageEvent('storage',{key:MOBILE_VIDEO_SOUND_KEY,newValue:null}));play.mockClear();
 vi.spyOn(HTMLMediaElement.prototype,'paused','get').mockImplementation(function(this: HTMLMediaElement){return states.get(this)??true;});
 vi.spyOn(HTMLMediaElement.prototype,'play').mockImplementation(play);
 vi.spyOn(HTMLMediaElement.prototype,'pause').mockImplementation(function(this: HTMLMediaElement){states.set(this,true);this.dispatchEvent(new Event('pause'));});
 vi.spyOn(HTMLMediaElement.prototype,'load').mockImplementation(()=>{});
});
afterEach(()=>{cleanup();vi.restoreAllMocks();});
const flow=(id:string)=>React.createElement(FlowVideo,{key:id,src:'/synthetic/'+id+'.mp4',autoPlay:true,mobileSound:true,modelId:'ltx25'});
describe('FlowVideo integration',()=>{
 it('starts fresh slots after repeated remounts despite audible autoplay rejection, retaining the sound preference',async()=>{
  const view=render(flow('0'));await waitFor(()=>expect(view.container.querySelector('video')!.paused).toBe(false));deny=true;
  for(let i=1;i<=12;i++){
   const old=view.container.querySelector('video')!;view.rerender(flow(String(i)));const video=view.container.querySelector('video')!;
   await waitFor(()=>expect(video.paused).toBe(false));expect(video.muted).toBe(true);fireEvent.volumeChange(video);
   expect(localStorage.getItem(MOBILE_VIDEO_SOUND_KEY)).toBeNull();expect(old.paused).toBe(true);expect(old.hasAttribute('src')).toBe(false);
  }
  deny=false;act(()=>document.dispatchEvent(new Event('pointerup')));
  expect(view.container.querySelector('video')!.muted).toBe(false);
 });
 it('recovers a browser pause without reload, seek or tap; intentionally paused ordinary viewers stay paused',async()=>{
  const view=render(React.createElement('div',null,flow('flow'),React.createElement(ManagedVideo,{src:'/synthetic/normal.mp4',autoPlay:true,mobileSound:true,modelId:'ltx25'})));
  const [video,ordinary]=[...view.container.querySelectorAll('video')];await waitFor(()=>expect(video.paused||ordinary.paused).toBe(false));
  video.currentTime=2.5;vi.mocked(HTMLMediaElement.prototype.load).mockClear();act(()=>{video.pause();ordinary.pause();});
  await waitFor(()=>expect(video.paused).toBe(false));expect(ordinary.paused).toBe(true);expect(video.currentTime).toBe(2.5);expect(HTMLMediaElement.prototype.load).not.toHaveBeenCalled();
 });
 it('explicit global mute/unmute still affects every player after a temporary autoplay fallback',async()=>{
  deny=true;const view=render(React.createElement('div',null,flow('one'),flow('two')));const videos=[...view.container.querySelectorAll('video')];
  await waitFor(()=>expect(videos.every(v=>!v.paused&&v.muted)).toBe(true));
  act(()=>setMobileVideoSound(false));for(const v of videos)fireEvent.volumeChange(v);expect(localStorage.getItem(MOBILE_VIDEO_SOUND_KEY)).toBe('off');
  deny=false;act(()=>setMobileVideoSound(true));for(const v of videos)fireEvent.volumeChange(v);
  expect(videos.every(v=>!v.muted)).toBe(true);expect(localStorage.getItem(MOBILE_VIDEO_SOUND_KEY)).toBe('on');
 });
});
