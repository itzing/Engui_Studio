// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
const studio=vi.hoisted(()=>({activeWorkspaceId:'test-a'}));
vi.mock('@/lib/context/StudioContext',()=>({useStudio:()=>studio}));
vi.mock('next/link',()=>({default:({children,...props}:React.PropsWithChildren<Record<string,unknown>>)=>React.createElement('a',props,children)}));
import MobileTagPreview from '@/components/mobile/gallery/MobileTagPreview';
import { chooseBrowserWorkspace } from '@/lib/workspaces/client';
let fetchMock:ReturnType<typeof vi.fn>;
const json=(preview:unknown,status=200)=>new Response(JSON.stringify({success:true,preview}),{status});
const completed={id:'synthetic-run',status:'completed',errorCode:null,createdAt:'2026-12-12T00:00:00Z',model:'synthetic-vision',ruleVersion:'test-v1',stale:false,result:{mediaKind:'video',promptAvailable:true,tags:[{id:'one',name:'Blue circle',visual:'yes',prompt:'no'},{id:'two',name:'Square',visual:'unclear',prompt:'yes'},{id:'three',name:'Triangle',visual:'no',prompt:'not_checked'}]}};
const mount=(id='asset-a')=>render(React.createElement(MobileTagPreview,{assetId:id}));
beforeEach(()=>{studio.activeWorkspaceId='test-a';chooseBrowserWorkspace('test-a');fetchMock=vi.fn().mockImplementation(()=>Promise.resolve(json(null)));vi.stubGlobal('fetch',fetchMock);});
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
const ready=()=>waitFor(()=>expect(screen.getByRole('button',{name:'Test tags'})).toBeEnabled());
describe('mobile manual tag preview',()=>{
 it('loads status only and starts with an opaque request key, never sends asset content',async()=>{
   mount();await ready();expect(fetchMock).toHaveBeenCalledTimes(1);expect(fetchMock.mock.calls[0][0]).toBe('/api/mobile/tag-previews/asset-a');
   expect(new Headers(fetchMock.mock.calls[0][1].headers).get('x-workspace-id')).toBe('test-a');
   fetchMock.mockResolvedValueOnce(json({...completed,status:'running',result:null}));fireEvent.click(screen.getByRole('button',{name:'Test tags'}));
   await screen.findByText(/Testing with the local model/);expect(screen.getByRole('button',{name:'Testing…'})).toBeDisabled();
   expect(Object.keys(JSON.parse(fetchMock.mock.calls[1][1].body))).toEqual(['requestKey']);expect(screen.queryByText('Save tags')).not.toBeInTheDocument();
 });
 it('renders persisted decisions by evidence source and exposes all decisions on demand',async()=>{
   fetchMock.mockResolvedValueOnce(json(completed));mount();await screen.findByText('2 matched tags');
   expect(screen.getByText('Blue circle')).toBeInTheDocument();expect(screen.queryByText('Triangle')).not.toBeInTheDocument();
   fireEvent.click(screen.getByRole('button',{name:'Show all decisions'}));expect(screen.getByText('Triangle')).toBeInTheDocument();expect(screen.getByText('Cover: Unclear')).toBeInTheDocument();expect(screen.getByText('Prompt: Not checked')).toBeInTheDocument();
 });
 it('cancels the current test without any tag mutation',async()=>{
   fetchMock.mockResolvedValueOnce(json({...completed,status:'running',result:null}));mount();
   const cancel=await screen.findByRole('button',{name:'Cancel test'});fetchMock.mockResolvedValueOnce(json({...completed,status:'cancelled',result:null}));fireEvent.click(cancel);
   await screen.findByText('Test cancelled. No tags were changed.');expect(fetchMock.mock.calls[1][1].method).toBe('DELETE');expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({id:'synthetic-run'});
 });
 it('shows safe errors, missing prompt and stale warnings without raw server text',async()=>{
   fetchMock.mockResolvedValueOnce(json({...completed,stale:true,result:{...completed.result,promptAvailable:false}}));mount();
   await screen.findByText(/dictionary or source changed/);expect(screen.getByText(/No saved prompt/)).toBeInTheDocument();
   fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({success:false,code:'MODEL_UNAVAILABLE',error:'PRIVATE_SYNTHETIC_RESPONSE'}),{status:503}));fireEvent.click(screen.getByRole('button',{name:'Test again'}));
   await screen.findByText(/local vision model is unavailable/);expect(screen.queryByText('PRIVATE_SYNTHETIC_RESPONSE')).not.toBeInTheDocument();
 });
 it('discards late results after a workspace switch',async()=>{
   let release!:(r:Response)=>void;fetchMock.mockReturnValueOnce(new Promise<Response>(resolve=>{release=resolve;}));const view=mount();
   studio.activeWorkspaceId='test-b';chooseBrowserWorkspace('test-b');view.rerender(React.createElement(MobileTagPreview,{assetId:'asset-a'}));await ready();release(json(completed));
   await waitFor(()=>expect(screen.queryByText('Blue circle')).not.toBeInTheDocument());
 });
 it('reuses the same key after a connection loss and suppresses duplicate clicks',async()=>{
   mount();await ready();fetchMock.mockRejectedValueOnce(new Error('offline'));fireEvent.click(screen.getByRole('button',{name:'Test tags'}));
   await screen.findByText(/Connection lost/);const first=JSON.parse(fetchMock.mock.calls[1][1].body).requestKey;
   fetchMock.mockResolvedValueOnce(json(completed));fireEvent.click(screen.getByRole('button',{name:'Test tags'}));fireEvent.click(screen.getByRole('button',{name:'Test tags'}));
   await screen.findByText('2 matched tags');expect(fetchMock.mock.calls.filter(c=>c[1]?.method==='POST')).toHaveLength(2);expect(JSON.parse(fetchMock.mock.calls[2][1].body).requestKey).toBe(first);
 });
});
