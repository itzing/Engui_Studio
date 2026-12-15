/** @vitest-environment jsdom */
import React from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useMobileGalleryScreen } from '@/hooks/gallery/useMobileGalleryScreen';

const mocks = vi.hoisted(() => ({ fetch: vi.fn(), workspaceId: 'ws-1', index: 96, missing: false }));
vi.mock('@/lib/context/StudioContext', () => ({ useStudio: () => ({ activeWorkspaceId: mocks.workspaceId, workspaces: [] }) }));
vi.mock('@/lib/workspaces/useWorkspaceFetch', () => ({ useWorkspaceFetch: () => mocks.fetch }));
const key = (ws = 'ws-1') => `engui.gallery.lastViewed.${ws}`;
const queries = () => mocks.fetch.mock.calls.map(([url]) => new URL(url, 'http://localhost').searchParams);
beforeEach(() => {
  localStorage.clear(); sessionStorage.clear(); mocks.workspaceId = 'ws-1'; mocks.index = 96; mocks.missing = false; mocks.fetch.mockReset();
  mocks.fetch.mockImplementation(async (url: string) => {
    const params = new URL(url, 'http://localhost').searchParams;
    const workspaceId = params.get('workspaceId')!;
    const anchor = params.get('focusAssetId');
    const found = !!anchor && !mocks.missing;
    const page = found ? Math.floor(mocks.index / 24) + 1 : Number(params.get('page'));
    const total = mocks.index + 1;
    return { ok: true, json: async () => ({ success: true,
      assets: Array.from({ length: Math.min(24, total - (page - 1) * 24) }, (_, i) => ({
        id: found && (page - 1) * 24 + i === mocks.index ? anchor : `${workspaceId}-item-${(page - 1) * 24 + i}`,
        workspaceId, type: 'image', originalUrl: '/synthetic.png', favorited: false, trashed: false, addedToGalleryAt: '2026-12-15',
      })),
      pagination: { page, limit: 24, totalCount: total },
      ...(anchor ? { focus: { assetId: anchor, found, absoluteIndex: found ? mocks.index : null } } : {}),
    }) };
  });
});

describe('Mobile Gallery automatic Details return', () => {
  it('restores a filtered remount by stable ID at its current index, without changing manual bookmarks', async () => {
    localStorage.setItem('engui.mobile.gallery.tagQuery.ws-1', 'blue_square');
    const first = renderHook(() => useMobileGalleryScreen());
    await waitFor(() => expect(first.result.current.isLoading).toBe(false));
    await act(async () => { await first.result.current.ensureRangeLoaded(96, 96); });
    const asset = first.result.current.itemsByAbsoluteIndex[96];
    act(() => first.result.current.selectAsset(asset, 96));
    first.unmount();
    mocks.index = 105; mocks.fetch.mockClear();
    const returned = renderHook(() => useMobileGalleryScreen());
    await waitFor(() => expect(returned.result.current.restoreAbsoluteIndex).toBe(105));
    expect(queries()[0].get('focusAssetId')).toBe(asset.id);
    expect(queries()[0].get('q')).toBe('blue_square');
    expect(returned.result.current.selectedAssetId).toBe(asset.id);
    expect(returned.result.current.positionRestoreResult).toBeNull();
    expect(returned.result.current.restoreViewportOffset).toBeNull();
  });
  it('does not apply the old position to a new search, media change or manual clear', async () => {
    localStorage.setItem('engui.mobile.gallery.tagQuery.ws-1', 'blue_square'); localStorage.setItem(key(), 'anchor');
    const hook = renderHook(() => useMobileGalleryScreen());
    await waitFor(() => expect(hook.result.current.restoreAbsoluteIndex).toBe(96));
    for (const change of [() => hook.result.current.setQuery('round_shape'), () => hook.result.current.toggleMediaFilter('video'), () => hook.result.current.setQuery('')]) {
      mocks.fetch.mockClear(); act(change);
      await waitFor(() => expect(hook.result.current.isLoading).toBe(false));
      expect(queries().length).toBeGreaterThan(0);
      expect(queries().every(q => !q.has('focusAssetId'))).toBe(true);
      expect(hook.result.current.restoreAbsoluteIndex).toBeNull();
      expect(hook.result.current.selectedAbsoluteIndex).toBe(0);
    }
  });
  it('restores workspace-specific anchors without overwriting them with the previous selection', async () => {
    for (const ws of ['ws-1', 'ws-2']) {
      localStorage.setItem(key(ws), `anchor-${ws}`);
      localStorage.setItem(`engui.mobile.gallery.tagQuery.${ws}`, `tag_${ws}`);
    }
    const hook = renderHook(() => useMobileGalleryScreen());
    await waitFor(() => expect(hook.result.current.selectedAssetId).toBe('anchor-ws-1'));
    mocks.fetch.mockClear(); mocks.workspaceId = 'ws-2'; hook.rerender();
    await waitFor(() => expect(hook.result.current.selectedAssetId).toBe('anchor-ws-2'));
    expect(queries()[0].get('q')).toBe('tag_ws-2');
    expect(localStorage.getItem(key('ws-1'))).toBe('anchor-ws-1');
    expect(localStorage.getItem(key('ws-2'))).toBe('anchor-ws-2');
  });
  it('falls back to the first result when the remembered item no longer matches', async () => {
    localStorage.setItem('engui.mobile.gallery.tagQuery.ws-1', 'blue_square'); localStorage.setItem(key(), 'missing'); mocks.missing = true;
    const hook = renderHook(() => useMobileGalleryScreen());
    await waitFor(() => expect(hook.result.current.isLoading).toBe(false));
    expect(hook.result.current.query).toBe('blue_square');
    expect(hook.result.current.selectedAssetId).toBe('ws-1-item-0');
    expect(hook.result.current.restoreAbsoluteIndex).toBeNull();
    expect(hook.result.current.error).toBeNull();
  });
  it('survives StrictMode effect replay on filtered initial hydration', async () => {
    localStorage.setItem('engui.mobile.gallery.tagQuery.ws-1', 'blue_square'); localStorage.setItem(key(), 'anchor');
    const hook = renderHook(() => useMobileGalleryScreen(), { wrapper: ({ children }) => React.createElement(React.StrictMode, null, children) });
    await waitFor(() => expect(hook.result.current.restoreAbsoluteIndex).toBe(96));
    expect(hook.result.current.selectedAssetId).toBe('anchor');
  });
  it('leaves Desktop filtered searches without automatic anchor restoration', async () => {
    localStorage.setItem(key(), 'anchor');
    const hook = renderHook(() => useMobileGalleryScreen('desktop'));
    await waitFor(() => expect(hook.result.current.isLoading).toBe(false));
    mocks.fetch.mockClear(); act(() => hook.result.current.setQuery('blue_square'));
    await waitFor(() => expect(hook.result.current.isLoading).toBe(false));
    expect(queries().every(q => !q.has('focusAssetId'))).toBe(true);
  });
});
