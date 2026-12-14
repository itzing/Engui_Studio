// @vitest-environment jsdom
import React from 'react';
import { afterEach,beforeEach,expect,it,vi } from 'vitest';
import { cleanup,fireEvent,render,screen,waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
const studio=vi.hoisted(()=>({activeWorkspaceId:'test-a'}));
vi.mock('@/lib/context/StudioContext',()=>({useStudio:()=>studio}));
import MobileTaggers from '@/components/mobile/MobileTaggers';
import { chooseBrowserWorkspace } from '@/lib/workspaces/client';
const result={modelRevision:'synthetic',device:'cuda',inferenceMs:123,scores:[{tag:'blue_square',score:0.9},{tag:'circle',score:0.1},{tag:'<img src=x onerror=alert(1)>',score:0.01}]};
const saved={id:'synthetic-run',models:[{modelKey:'swinv2',status:'completed',errorCode:null,durationMs:1200,result}],status:'completed',errorCode:null,createdAt:'2026-12-14T00:00:00Z',durationMs:1200,stale:false};
let fetchMock:ReturnType<typeof vi.fn>,row:unknown=null;
const json=(run:unknown=null)=>new Response(JSON.stringify({success:true,run}));
const mount=()=>render(React.createElement(MobileTaggers,{kind:'gallery',targetId:'asset-a'}));
beforeEach(()=>{row=null;studio.activeWorkspaceId='test-a';chooseBrowserWorkspace('test-a');fetchMock=vi.fn().mockImplementation((_url,opts)=>{if(opts.method==='POST')row={...saved,status:'running',models:[{modelKey:'swinv2',status:'running',result:null,durationMs:null,errorCode:null}]};if(opts.method==='DELETE')row={...saved,status:'cancelled',models:[{modelKey:'swinv2',status:'cancelled',result:null,durationMs:null,errorCode:null}]};return Promise.resolve(json(row));});vi.stubGlobal('fetch',fetchMock);});
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
const ready=()=>waitFor(()=>expect(screen.getByRole('button',{name:'Run taggers'})).toBeEnabled());
it('runs only on click and sends no dictionary, prompts, media or cloud choice',async()=>{
 mount();await ready();expect(fetchMock.mock.calls.filter(c=>c[1].method==='POST')).toHaveLength(0);
 fireEvent.click(screen.getByRole('button',{name:'Run taggers'}));await screen.findByText(/Working in the background/);const posts=fetchMock.mock.calls.filter(c=>c[1].method==='POST');expect(posts).toHaveLength(1);expect(Object.keys(JSON.parse(posts[0][1].body))).toEqual(['requestKey','models']);
});
it('restores scores and filters locally including literal low-score labels',async()=>{
 row=saved;mount();await screen.findByText('blue_square');expect(screen.queryByText('circle')).toBeNull();
 fireEvent.change(screen.getByLabelText('WD SwinV2 cutoff'),{target:{value:'0'}});expect(screen.getByText('circle')).toBeVisible();expect(screen.getByLabelText('Tagger scores').querySelector('img')).toBeNull();
 fireEvent.change(screen.getByLabelText('Search tagger tags'),{target:{value:'circle'}});expect(screen.queryByText('blue_square')).toBeNull();expect(fetchMock.mock.calls.filter(c=>c[1].method==='POST')).toHaveLength(0);
});
it('cancels the persisted request',async()=>{
 row={...saved,status:'running',models:[{modelKey:'swinv2',status:'running',result:null,durationMs:null,errorCode:null}]};mount();fireEvent.click(await screen.findByRole('button',{name:'Cancel'}));await screen.findByText(/Cancelled. Completed model/);expect(JSON.parse(fetchMock.mock.calls.find(c=>c[1].method==='DELETE')![1].body)).toEqual({id:saved.id});
});
it('keeps selected job outputs separate without saving to gallery',async()=>{
 render(React.createElement(MobileTaggers,{kind:'jobs',targetId:'job-a',outputs:[{outputId:'output-1',type:'image'},{outputId:'output-2',type:'image'}]}));await ready();row=saved;fireEvent.change(screen.getByLabelText('Tagger output'),{target:{value:'output-2'}});await screen.findByText('blue_square');expect(fetchMock.mock.calls.at(-1)![0]).toContain('/jobs/job-a?outputId=output-2');expect(fetchMock.mock.calls.some(c=>c[1].method==='POST')).toBe(false);
});
it('never exposes raw provider errors',async()=>{
 mount();await ready();fetchMock.mockImplementation((_url,opts)=>opts.method==='POST'?Promise.resolve(new Response(JSON.stringify({success:false,code:'MODEL_UNAVAILABLE',error:'PRIVATE_BODY'}),{status:503})):Promise.resolve(json()));
 fireEvent.click(screen.getByRole('button',{name:'Run taggers'}));await screen.findByRole('alert');expect(screen.queryByText('PRIVATE_BODY')).toBeNull();
});

it('compares independent vocabularies, filters disagreements and keeps saved results when changing selection',async()=>{
 row={...saved,models:[saved.models[0],{modelKey:'eva02',status:'completed',errorCode:null,durationMs:1000,result:{...result,scores:[{tag:'blue_square',score:0.2},{tag:'eva_only',score:0.9}]}}]};
 mount();await screen.findByText('eva_only');
 expect(screen.getByText('Not in vocabulary')).toBeVisible();
 fireEvent.click(screen.getByRole('checkbox',{name:'WD EVA02'}));expect(screen.getByText('eva_only')).toBeVisible();
 fireEvent.change(screen.getByLabelText('Tagger comparison filter'),{target:{value:'differences'}});
 expect(screen.getByText('blue_square')).toBeVisible();expect(screen.queryByText('eva_only')).toBeNull();
 fireEvent.click(screen.getByRole('button',{name:'Run taggers'}));await screen.findByText(/Working in the background/);
 const post=fetchMock.mock.calls.find(c=>c[1].method==='POST');expect(JSON.parse(post![1].body).models).toEqual(['swinv2']);
});
it('shows a completed result beside a failed model without inventing a zero score',async()=>{
 row={...saved,models:[saved.models[0],{modelKey:'eva02',status:'failed',errorCode:'MODEL_UNAVAILABLE',durationMs:100,result:null}]};
 mount();await screen.findByText('blue_square');expect(screen.getByText('Failed')).toBeVisible();expect(screen.queryByText('Not in vocabulary')).toBeNull();
});
