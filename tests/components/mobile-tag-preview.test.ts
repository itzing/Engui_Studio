// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
const studio=vi.hoisted(()=>({activeWorkspaceId:'test-a'}));
vi.mock('@/lib/context/StudioContext',()=>({useStudio:()=>studio}));
vi.mock('next/link',()=>({default:({children,...props}:React.PropsWithChildren<Record<string,unknown>>)=>React.createElement('a',props,children)}));
import MobileTagPreview from '@/components/mobile/gallery/MobileTagPreview';
import { chooseBrowserWorkspace } from '@/lib/workspaces/client';
import { publicTagModels, DEFAULT_TAG_MODEL } from '@/lib/tagPreview/models';
import type { TagPreviewView } from '@/lib/tagPreview/types';
let fetchMock:ReturnType<typeof vi.fn>;
const models=publicTagModels();
const json=(previews:TagPreviewView[]=[],status=200)=>new Response(JSON.stringify({success:true,models,previews}),{status});
const completed:TagPreviewView={id:'synthetic-run',modelKey:DEFAULT_TAG_MODEL,modelLabel:models[0].label,comparisonId:'synthetic-batch',inputFingerprint:'same-input',durationMs:1200,loadMs:200,status:'completed',errorCode:null,createdAt:'2026-12-12T00:00:00Z',updatedAt:'2026-12-12T00:00:01Z',model:'synthetic-vision',ruleVersion:'test-v1',stale:false,result:{mediaKind:'video',promptAvailable:true,tags:[{id:'one',name:'Blue circle',revision:1,visual:'yes',prompt:'no'},{id:'two',name:'Square',revision:1,visual:'unclear',prompt:'yes'},{id:'three',name:'Triangle',revision:1,visual:'no',prompt:'not_checked'}]}};
const second=():TagPreviewView=>({...completed,id:'synthetic-second',modelKey:models[1].id,modelLabel:models[1].label,result:{...completed.result!,tags:completed.result!.tags.map(tag=>tag.id==='one'?{...tag,visual:'no'}:tag)}});
const mount=(id='asset-a')=>render(React.createElement(MobileTagPreview,{assetId:id}));
beforeEach(()=>{studio.activeWorkspaceId='test-a';chooseBrowserWorkspace('test-a');fetchMock=vi.fn().mockImplementation(()=>Promise.resolve(json()));vi.stubGlobal('fetch',fetchMock);});
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
const ready=()=>waitFor(()=>expect(screen.getByRole('button',{name:'Test tags'})).toBeEnabled());
const pick=(index:number)=>fireEvent.click(screen.getByRole('checkbox',{name:models[index].label}));
describe('mobile manual model comparison',()=>{
 it('loads status only; choosing models never starts inference',async()=>{
   mount();await ready();expect(fetchMock).toHaveBeenCalledTimes(1);expect(fetchMock.mock.calls[0][0]).toBe('/api/mobile/tag-previews/asset-a');
   expect(new Headers(fetchMock.mock.calls[0][1].headers).get('x-workspace-id')).toBe('test-a');
   pick(1);expect(fetchMock).toHaveBeenCalledTimes(1);
   fetchMock.mockResolvedValueOnce(json([{...completed,status:'queued',result:null},{...second(),status:'queued',result:null}]));
   fireEvent.click(screen.getByRole('button',{name:'Compare selected (2)'}));
   await screen.findByText(/Testing the selected models/);
   const payload=JSON.parse(fetchMock.mock.calls[1][1].body);expect(Object.keys(payload)).toEqual(['requestKey','modelIds']);expect(payload.modelIds).toEqual([models[0].id,models[1].id]);
   expect(screen.queryByText('Save tags')).not.toBeInTheDocument();
 });
 it('renders independent image/prompt decisions and filters real disagreements',async()=>{
   fetchMock.mockResolvedValueOnce(json([completed,second()]));mount();await screen.findByText('2 matched tags');pick(1);
   expect(screen.getByText('Blue circle')).toBeInTheDocument();expect(screen.queryByText('Triangle')).not.toBeInTheDocument();
   fireEvent.change(screen.getByRole('combobox',{name:'Filter tag decisions'}),{target:{value:'all'}});
   expect(screen.getByText('Triangle')).toBeInTheDocument();
   fireEvent.change(screen.getByRole('combobox',{name:'Filter tag decisions'}),{target:{value:'differences'}});
   expect(screen.getByText('Blue circle')).toBeInTheDocument();expect(screen.queryByText('Square')).not.toBeInTheDocument();
   const first=screen.getByLabelText('Blue circle: '+models[0].label),other=screen.getByLabelText('Blue circle: '+models[1].label);
   expect(within(first).getByText('Matched')).toBeInTheDocument();expect(within(other).getAllByText('Not matched')).toHaveLength(2);
 });
 it('shows absent and failed tests as such, never as negative decisions',async()=>{
   fetchMock.mockResolvedValueOnce(json([completed,{...second(),status:'failed',errorCode:'INVALID_OUTPUT',result:null}]));mount();await screen.findByText('2 matched tags');
   fireEvent.click(screen.getByRole('button',{name:'Select all models'}));
   expect(within(screen.getByLabelText('Blue circle: '+models[1].label)).getAllByText('Failed')).toHaveLength(2);
   expect(within(screen.getByLabelText('Blue circle: '+models[2].label)).getAllByText('Not tested')).toHaveLength(2);
   expect(screen.getByRole('option',{name:'Differences only'})).toBeDisabled();
 });
 it('cancels the current comparison using an opaque row ID',async()=>{
   fetchMock.mockResolvedValueOnce(json([{...completed,status:'queued',result:null}]));mount();
   const cancel=await screen.findByRole('button',{name:'Cancel test'});fetchMock.mockResolvedValueOnce(json([{...completed,status:'cancelled',result:null}]));fireEvent.click(cancel);
   await screen.findByText('Test cancelled. No tags were changed.');expect(fetchMock.mock.calls[1][1].method).toBe('DELETE');expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({id:'synthetic-run'});
 });
 it('flags stale/mixed snapshots and disables misleading difference filtering',async()=>{
   fetchMock.mockResolvedValueOnce(json([completed,{...second(),stale:true,inputFingerprint:'older-input',result:{...second().result!,promptAvailable:false}}]));mount();await screen.findByText('2 matched tags');pick(1);
   expect(screen.getByText(/dictionary, source or model changed/)).toBeInTheDocument();expect(screen.getByText(/No saved prompt/)).toBeInTheDocument();
   expect(screen.getByText(/outdated or use different inputs/)).toBeInTheDocument();expect(screen.getByRole('option',{name:'Differences only'})).toBeDisabled();
 });
 it('shows sanitized API errors without raw server text',async()=>{
   mount();await ready();fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({success:false,code:'MODEL_UNAVAILABLE',error:'PRIVATE_SYNTHETIC_RESPONSE'}),{status:503}));
   fireEvent.click(screen.getByRole('button',{name:'Test tags'}));await screen.findByText(/selected vision model is unavailable/);expect(screen.queryByText('PRIVATE_SYNTHETIC_RESPONSE')).not.toBeInTheDocument();
 });
 it('discards late results after a workspace switch',async()=>{
   let release!:(r:Response)=>void;fetchMock.mockReturnValueOnce(new Promise<Response>(resolve=>{release=resolve;}));const view=mount();
   studio.activeWorkspaceId='test-b';chooseBrowserWorkspace('test-b');view.rerender(React.createElement(MobileTagPreview,{assetId:'asset-a'}));await ready();release(json([completed]));
   await waitFor(()=>expect(screen.queryByText('Blue circle')).not.toBeInTheDocument());
 });
 it('reuses the same key after a connection loss and suppresses duplicate clicks',async()=>{
   mount();await ready();fetchMock.mockRejectedValueOnce(new Error('offline'));fireEvent.click(screen.getByRole('button',{name:'Test tags'}));
   await screen.findByText(/Connection lost/);const first=JSON.parse(fetchMock.mock.calls[1][1].body).requestKey;
   fetchMock.mockResolvedValueOnce(json([completed]));fireEvent.click(screen.getByRole('button',{name:'Test tags'}));fireEvent.click(screen.getByRole('button',{name:'Test tags'}));
   await screen.findByText('2 matched tags');expect(fetchMock.mock.calls.filter(c=>c[1]?.method==='POST')).toHaveLength(2);expect(JSON.parse(fetchMock.mock.calls[2][1].body).requestKey).toBe(first);
 });
 it('offers the cloud model without starting inference and preserves local comparison',async()=>{
   mount();await ready();const cloud=models.findIndex(model=>model.id==='qwen3-vl-32b-runpod');expect(cloud).toBeGreaterThan(0);pick(cloud);
   expect(screen.getByText(/RunPod is billed/)).toBeInTheDocument();expect(fetchMock).toHaveBeenCalledTimes(1);
   fetchMock.mockResolvedValueOnce(json());fireEvent.click(screen.getByRole('button',{name:'Compare selected (2)'}));await waitFor(()=>expect(fetchMock).toHaveBeenCalledTimes(2));
   expect(JSON.parse(fetchMock.mock.calls[1][1].body).modelIds).toEqual([DEFAULT_TAG_MODEL,'qwen3-vl-32b-runpod']);
 });
 it('disables submission when no model is selected',async()=>{mount();await ready();pick(0);expect(screen.getByRole('button',{name:'Test tags'})).toBeDisabled();});
});
