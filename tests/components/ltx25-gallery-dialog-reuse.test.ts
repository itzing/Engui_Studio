/**
 * @vitest-environment jsdom
 */
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GalleryAssetDialog, type GalleryAssetDialogAsset } from '@/components/workspace/GalleryAssetDialog';
import { DETAILS_PROMPT_MODE_STORAGE_KEY } from '@/lib/detailsPromptModePreference';

const { scopedFetch } = vi.hoisted(() => ({ scopedFetch: vi.fn() }));
vi.mock('@/lib/workspaces/useWorkspaceFetch', () => ({ useWorkspaceFetch: () => scopedFetch }));
vi.mock('@/components/ui/toast', () => ({ useToast: () => ({ showToast: vi.fn() }) }));

const summary: GalleryAssetDialogAsset = {
  id: 'synthetic-image', workspaceId: 'synthetic-workspace', type: 'image', originalUrl: '/synthetic/image.svg',
  favorited: false, trashed: false, userTags: ['synthetic-current'], autoTags: [],
  prompt: null, promptTemplate: null, resolvedPrompt: null, sourceImagePrompt: null,
  addedToGalleryAt: '2026-12-20T00:00:00Z',
};
const imageDetail = { ...summary, prompt: 'Synthetic {shape} image', promptTemplate: 'Synthetic {shape} image', resolvedPrompt: 'Synthetic square image', seed: 12345 };
const videoSummary = { ...summary, id: 'synthetic-video', type: 'video' as const, modelId: 'wan22', originalUrl: '/synthetic/video.mp4' };
const videoDetail = { ...videoSummary, prompt: 'Synthetic {motion} video', resolvedPrompt: 'Synthetic rotating video', sourceImagePrompt: 'Synthetic {shape} source', sourceImageResolvedPrompt: 'Synthetic square source' };
const callbacks = { onOpenChange: vi.fn(), onToggleFavorite: vi.fn(), onTrash: vi.fn(), onPermanentDelete: vi.fn(), onSaveTags: vi.fn(), onRemoveAutoTag: vi.fn(), onTagClick: vi.fn() };
const view = (asset: GalleryAssetDialogAsset = summary, open = true) => React.createElement(GalleryAssetDialog, { ...callbacks, asset, open });
const response = (asset: GalleryAssetDialogAsset, ok = true) => ({ ok, json: async () => ({ success: ok, asset }) });
function deferred() {
  let resolve!: (value: ReturnType<typeof response>) => void;
  const promise = new Promise<ReturnType<typeof response>>(complete => { resolve = complete; });
  return { promise, resolve };
}

describe('LTX-2.5 explicit reuse actions', () => {
beforeEach(() => {
    window.localStorage.clear();
    scopedFetch.mockReset().mockImplementation(() => new Promise(() => {}));
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: vi.fn().mockResolvedValue(undefined) } });
  });
afterEach(cleanup);
it.each(['image', 'video'] as const)('offers explicit LTX reuse for a %s without replacing WAN actions',async type=>{
    const asset={...imageDetail,type,modelId:type==='video'?'ltx25':'krea2-turbo'};
    scopedFetch.mockImplementation((url:string)=>url.endsWith('/reuse') ? Promise.resolve({ok:false,json:async()=>({success:false,error:'Synthetic stop after request'})}) : Promise.resolve(response(asset)));
    render(view(asset));
    if(type==='image')expect(screen.getByRole('button',{name:'Open in img2vid'})).toBeTruthy();
    fireEvent.click(await screen.findByRole('button',{name:'Open in LTX-2.5 I2V'}));
    await waitFor(()=>expect(scopedFetch.mock.calls.some(([url,init])=>String(url).endsWith('/reuse')&&JSON.parse(init.body).targetModelId==='ltx25')).toBe(true));
  });
});
