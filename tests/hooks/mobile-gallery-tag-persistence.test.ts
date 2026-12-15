/** @vitest-environment jsdom */
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useMobileGalleryScreen } from '@/hooks/gallery/useMobileGalleryScreen';
import MobileTagControls from '@/components/mobile/gallery/MobileTagControls';
import MobileGalleryTagSearch from '@/components/mobile/gallery/MobileGalleryTagSearch';

const workspace = vi.hoisted(() => ({ id: 'ws-one' }));
vi.mock('@/lib/context/StudioContext', () => ({ useStudio: () => ({ activeWorkspaceId: workspace.id, workspaces: [] }) }));
vi.mock('@/lib/workspaces/useWorkspaceFetch', () => ({ useWorkspaceFetch: () => globalThis.fetch }));
vi.mock('@/lib/workspaces/client', () => ({
  workspaceFetchFor: () => globalThis.fetch,
  workspaceStorage: () => null,
}));
const query = 'blue_square any:round_shape,triangle -red_circle';
const key = (ws: string) => `engui.mobile.gallery.tagQuery.${ws}`;
const feed = { id: 'feed-shapes', name: 'Synthetic shapes', query, optionsJson: JSON.stringify({bucket:'draft',type:'video',favoritesOnly:true}) };
let requests: URL[];
let fetchMock: ReturnType<typeof vi.fn>;
function Probe({ surface = 'mobile' }: { surface?: 'mobile' | 'desktop' }) {
  const g = useMobileGalleryScreen(surface);
  return React.createElement(React.Fragment, null,
    React.createElement('output', { 'data-testid': 'query' }, g.query),
    React.createElement('output', { 'data-testid': 'options' }, JSON.stringify([g.semanticFilter,g.selectedFilters,g.favoritesOnly,g.showTrashed])),
    React.createElement('button', {onClick:()=>g.toggleGalleryTrash()}, 'Toggle trash'),
    React.createElement('button', {onClick:()=>void g.refresh()}, 'Refresh'),
    React.createElement(MobileGalleryTagSearch, {key:g.workspaceId,workspaceId:g.workspaceId,value:g.query,onSearch:g.setQuery}),
    React.createElement(MobileTagControls, {key:'controls-'+g.workspaceId,workspaceId:g.workspaceId,query:g.query,onQuery:g.setQuery,
      options:{bucket:g.semanticFilter,type:g.selectedFilters.join(','),favoritesOnly:g.favoritesOnly},
      onOptions:o=>{g.setSemanticFilter(o.bucket as typeof g.semanticFilter);g.applyMediaFilters(['video']);if(o.favoritesOnly!==g.favoritesOnly)g.toggleGalleryFavorites();}}),
  );
}
function lastQuery() { return requests.at(-1)?.searchParams.get('q') || ''; }
async function search(text: string) {
  fireEvent.change(screen.getByRole('combobox', {name:'Search tags'}), {target:{value:text}});
  fireEvent.click(screen.getByRole('button', {name:'Search'}));
  await waitFor(()=>expect(lastQuery()).toBe(text));
}
beforeEach(()=>{
  workspace.id='ws-one'; window.localStorage.clear(); requests=[];
  fetchMock=vi.fn(async (input: string) => {
    const u=new URL(String(input),'http://localhost');
    if(['/api/mobile/visual-gallery','/api/gallery/assets'].includes(u.pathname)) {
      requests.push(u);
      return {ok:true,json:async()=>({success:true,assets:[],pagination:{page:1,limit:24,totalCount:0,hasNextPage:false,hasPrevPage:false}})};
    }
    return {ok:true,json:async()=>({success:true,feeds:[feed],tags:[]})};
  });
  vi.stubGlobal('fetch',fetchMock);
});
afterEach(()=>{cleanup();vi.restoreAllMocks();vi.unstubAllGlobals();});

describe('mobile Gallery persistent tag filters',()=>{
  it('restores applied search before the first request after Details/remount and refresh',async()=>{
    const first=render(React.createElement(Probe)); await waitFor(()=>expect(requests.length).toBe(1));
    await search(query); await waitFor(()=>expect(localStorage.getItem(key('ws-one'))).toBe(query)); first.unmount();
    requests=[]; render(React.createElement(Probe));
    await waitFor(()=>expect(requests.length).toBe(1));
    expect(lastQuery()).toBe(query); expect((screen.getByRole('combobox',{name:'Search tags'}) as HTMLInputElement).value).toBe(query);
    fireEvent.click(screen.getByRole('button',{name:'Refresh'}));
    await waitFor(()=>expect(requests.length).toBe(2)); expect(requests.every(r=>r.searchParams.get('q')===query)).toBe(true);
  });
  it('restores a saved feed with its options, then clears tags without deleting the feed or options',async()=>{
    const first=render(React.createElement(Probe)); await screen.findByRole('option',{name:'Synthetic shapes'});
    fireEvent.change(screen.getByRole('combobox',{name:'Saved tag feed'}),{target:{value:feed.id}});
    await waitFor(()=>expect(lastQuery()).toBe(query)); first.unmount(); requests=[];
    render(React.createElement(Probe)); await waitFor(()=>expect(lastQuery()).toBe(query));
    expect(requests[0].searchParams.get('bucket')).toBe('draft'); expect(requests[0].searchParams.get('type')).toBe('video'); expect(requests[0].searchParams.get('favoritesOnly')).toBe('true');
    await waitFor(()=>expect((screen.getByRole('combobox',{name:'Saved tag feed'}) as HTMLSelectElement).value).toBe(feed.id));
    fireEvent.click(screen.getByRole('button',{name:'Clear tag filters'}));
    await waitFor(()=>expect(lastQuery()).toBe(''));
    expect((screen.getByRole('combobox',{name:'Search tags'}) as HTMLInputElement).value).toBe('');
    expect(screen.queryAllByRole('button',{name:/Remove (all|any|none)/})).toHaveLength(0);
    expect((screen.getByRole('combobox',{name:'Saved tag feed'}) as HTMLSelectElement).value).toBe('');
    expect(screen.getByRole('option',{name:'Synthetic shapes'})).toBeTruthy();
    expect(requests.at(-1)?.searchParams.get('type')).toBe('video');
    expect(fetchMock.mock.calls.every(call=>!(call[1] as RequestInit|undefined)?.method)).toBe(true);
    cleanup(); requests=[]; render(React.createElement(Probe)); await waitFor(()=>expect(requests.length).toBe(1)); expect(lastQuery()).toBe('');
  });
  it('keeps queries and feed options isolated when switching workspaces',async()=>{
    localStorage.setItem(key('ws-one'),'blue_square'); localStorage.setItem(key('ws-two'),'round_shape');
    localStorage.setItem('engui.mobile.gallery.mediaFilters.ws-two','["video"]');
    const view=render(React.createElement(Probe)); await waitFor(()=>expect(lastQuery()).toBe('blue_square'));
    requests=[]; workspace.id='ws-two'; view.rerender(React.createElement(Probe));
    await waitFor(()=>expect(lastQuery()).toBe('round_shape'));
    expect(requests.every(r=>r.searchParams.get('q')==='round_shape'&&r.searchParams.get('workspaceId')==='ws-two')).toBe(true);
    expect(localStorage.getItem(key('ws-one'))).toBe('blue_square'); expect(localStorage.getItem(key('ws-two'))).toBe('round_shape');
    expect(JSON.parse(localStorage.getItem('engui.mobile.gallery.mediaFilters.ws-two')!)).toEqual(['video']);
    requests=[]; workspace.id='ws-three'; view.rerender(React.createElement(Probe)); await waitFor(()=>expect(requests.length).toBe(1));
    expect(lastQuery()).toBe(''); expect(requests[0].searchParams.get('type')).toBe('all');
    workspace.id='ws-one'; view.rerender(React.createElement(Probe)); await waitFor(()=>expect(lastQuery()).toBe('blue_square'));
  });
  it('does not persist unsubmitted search drafts and Clear search removes the applied query too',async()=>{
    const first=render(React.createElement(Probe)); await waitFor(()=>expect(requests.length).toBe(1));
    fireEvent.change(screen.getByRole('combobox',{name:'Search tags'}),{target:{value:'unsubmitted'}});
    expect(localStorage.getItem(key('ws-one'))).toBe(''); first.unmount(); render(React.createElement(Probe));
    await search('blue_square'); fireEvent.change(screen.getByRole('combobox',{name:'Search tags'}),{target:{value:'unfinished_edit'}});
    fireEvent.click(screen.getByRole('button',{name:'Clear search'})); await waitFor(()=>expect(lastQuery()).toBe(''));
    expect(localStorage.getItem(key('ws-one'))).toBe(''); expect((screen.getByRole('combobox',{name:'Search tags'}) as HTMLInputElement).value).toBe('');
  });
  it('retains the trash view across remounts without changing query semantics',async()=>{
    const first=render(React.createElement(Probe)); await search('blue_square');
    fireEvent.click(screen.getByRole('button',{name:'Toggle trash'})); await waitFor(()=>expect(requests.at(-1)?.searchParams.get('onlyTrashed')).toBe('true'));
    first.unmount(); requests=[]; render(React.createElement(Probe)); await waitFor(()=>expect(requests.length).toBe(1));
    expect(lastQuery()).toBe('blue_square'); expect(requests[0].searchParams.get('onlyTrashed')).toBe('true');
  });
  it('keeps desktop tag query behavior unchanged',async()=>{
    localStorage.setItem(key('ws-one'),'mobile_only'); const first=render(React.createElement(Probe,{surface:'desktop'}));
    await waitFor(()=>expect(requests.length).toBe(1)); expect(lastQuery()).toBe('');
    await search('desktop_temporary'); first.unmount(); requests=[]; render(React.createElement(Probe,{surface:'desktop'}));
    await waitFor(()=>expect(requests.length).toBe(1)); expect(lastQuery()).toBe(''); expect(localStorage.getItem(key('ws-one'))).toBe('mobile_only');
  });
  it('still filters and clears when browser storage is blocked',async()=>{
    vi.spyOn(Storage.prototype,'getItem').mockImplementation(()=>{throw new Error('BLOCKED');});
    vi.spyOn(Storage.prototype,'setItem').mockImplementation(()=>{throw new Error('BLOCKED');});
    render(React.createElement(Probe)); await search('blue_square');
    fireEvent.click(screen.getByRole('button',{name:'Clear search'})); await waitFor(()=>expect(lastQuery()).toBe(''));
  });
});
