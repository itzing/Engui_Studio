// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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
afterEach(()=>{cleanup();vi.useRealTimers();vi.unstubAllGlobals();});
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
 it('shows failed tests as failures, never as negative decisions',async()=>{
   fetchMock.mockResolvedValueOnce(json([completed,{...second(),status:'failed',errorCode:'INVALID_OUTPUT',result:null}]));mount();await screen.findByText('2 matched tags');
   expect(within(screen.getByLabelText('Blue circle: '+models[1].label)).getAllByText('Failed')).toHaveLength(2);
   expect(screen.getAllByRole('checkbox')).toHaveLength(2);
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
 it('restores the latest available test independently of next selection and older results',async()=>{
   const older={...completed,comparisonId:'older-batch',stale:true};
   const latest={...second(),comparisonId:'latest-batch',createdAt:'2026-12-14T06:31:40Z',updatedAt:'2026-12-14T06:32:49Z'};
   fetchMock.mockImplementation(()=>Promise.resolve(json([older,latest])));
   const view=mount();await screen.findByLabelText(models[1].label+' status');
   expect(screen.getByRole('checkbox',{name:models[1].label})).toBeChecked();
   expect(screen.getByRole('checkbox',{name:models[0].label})).not.toBeChecked();
   expect(screen.queryByLabelText(models[0].label+' status')).not.toBeInTheDocument();
   expect(screen.queryByText(/outdated or use different inputs/)).not.toBeInTheDocument();
   pick(1);pick(0);
   expect(screen.getByLabelText(models[1].label+' status')).toBeInTheDocument();
   expect(screen.getByRole('button',{name:'Test again'})).toBeEnabled();
   fireEvent.change(screen.getByRole('combobox',{name:'Saved results scope'}),{target:{value:'all'}});
   expect(screen.getByLabelText(models[0].label+' status')).toBeInTheDocument();
   expect(screen.getByText(/outdated or use different inputs/)).toBeInTheDocument();
   view.unmount();mount();await screen.findByLabelText(models[1].label+' status');
   expect(screen.getByRole('combobox',{name:'Saved results scope'})).toHaveValue('latest');
   expect(screen.queryByLabelText(models[0].label+' status')).not.toBeInTheDocument();
   expect(screen.getByRole('checkbox',{name:models[1].label})).toBeChecked();
   expect(fetchMock.mock.calls.every(c=>!c[1]?.method||c[1].method==='GET')).toBe(true);
 });

 it('keeps a local/cloud test visible after leaving while pending and returning after completion',async()=>{
   const rows=[0,1].map(index=>({...completed,id:'pending-'+index,modelKey:models[index].id,modelLabel:models[index].label}));
   fetchMock.mockResolvedValueOnce(json(rows.map(row=>({...row,status:'queued',result:null}))));
   const view=mount();await screen.findByRole('button',{name:'Cancel test'});
   expect(screen.getByLabelText(models[1].label+' status')).toHaveTextContent('Queued');view.unmount();
   fetchMock.mockResolvedValueOnce(json(rows));mount();await screen.findByLabelText(models[1].label+' status');
   expect(screen.getByLabelText(models[1].label+' status')).toHaveTextContent('matched tags');
   expect(screen.getByLabelText(models[0].label+' status')).toHaveTextContent('matched tags');
   expect(screen.queryByRole('button',{name:'Cancel test'})).not.toBeInTheDocument();
   expect(fetchMock.mock.calls).toHaveLength(2);
 });
 it('polls the displayed comparison without overwriting next-test checkbox edits',async()=>{
   vi.useFakeTimers();
   const row={...completed,modelKey:models[0].id,modelLabel:models[0].label};
   fetchMock.mockResolvedValueOnce(json([{...row,status:'running',result:null}])).mockResolvedValueOnce(json([row]));
   mount();await act(async()=>{});pick(0);pick(1);
   await act(async()=>{await vi.advanceTimersByTimeAsync(2500);});
   expect(screen.getByRole('checkbox',{name:models[1].label})).toBeChecked();
   expect(screen.getByRole('checkbox',{name:models[0].label})).not.toBeChecked();
   expect(screen.getByLabelText(models[0].label+' status')).toHaveTextContent('matched tags');
   expect(fetchMock.mock.calls).toHaveLength(2);
 });
 it('resets restored selection and result scope when the asset changes',async()=>{
   const cloud={...completed,modelKey:models[1].id,modelLabel:models[1].label};
   fetchMock.mockResolvedValueOnce(json([cloud]));const view=mount();await screen.findByLabelText(models[1].label+' status');
   fireEvent.change(screen.getByRole('combobox',{name:'Saved results scope'}),{target:{value:'all'}});
   fetchMock.mockResolvedValueOnce(json([completed]));view.rerender(React.createElement(MobileTagPreview,{assetId:'asset-b'}));
   await screen.findByLabelText(models[0].label+' status');
   expect(screen.getByRole('checkbox',{name:models[0].label})).toBeChecked();
   expect(screen.getByRole('checkbox',{name:models[1].label})).not.toBeChecked();
   expect(screen.getByRole('combobox',{name:'Saved results scope'})).toHaveValue('latest');
   expect(screen.queryByLabelText(models[1].label+' status')).not.toBeInTheDocument();
 });
 it('shows a newly submitted comparison even when viewing all saved models',async()=>{
   fetchMock.mockResolvedValueOnce(json([completed]));mount();await screen.findByText('2 matched tags');
   fireEvent.change(screen.getByRole('combobox',{name:'Saved results scope'}),{target:{value:'all'}});pick(0);pick(1);
   const cloud={...completed,id:'cloud-run',modelKey:models[1].id,modelLabel:models[1].label,comparisonId:'cloud-batch',createdAt:'2026-12-14T00:00:00Z',status:'queued' as const,result:null};
   fetchMock.mockResolvedValueOnce(json([completed,cloud]));fireEvent.click(screen.getByRole('button',{name:'Test tags'}));
   await screen.findByLabelText(models[1].label+' status');
   expect(screen.getByRole('combobox',{name:'Saved results scope'})).toHaveValue('latest');
   expect(screen.queryByLabelText(models[0].label+' status')).not.toBeInTheDocument();
   expect(JSON.parse(fetchMock.mock.calls[1][1].body).modelIds).toEqual([models[1].id]);
 });
 it('supports a legacy result without a comparison ID',async()=>{
   fetchMock.mockResolvedValueOnce(json([{...second(),comparisonId:null}]));mount();await screen.findByLabelText(models[1].label+' status');
   expect(screen.getByRole('checkbox',{name:models[1].label})).toBeChecked();
   expect(screen.getByRole('button',{name:'Test again'})).toBeEnabled();
 });

 it('filters retired choices and pending/results from older API responses without inference',async()=>{
   const retired=['gemma4-e2b-qat','qwen35-4b-heretic','joycaption-beta-one-8b'];
   fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({success:true,models:[...models,...retired.map(id=>({id,label:id,shortLabel:id}))],previews:retired.map((modelKey,index)=>({...completed,id:'retired-'+index,modelKey,modelLabel:modelKey,status:index===0?'running':'completed',createdAt:'2099-01-01'}))})));
   mount();await ready();
   expect(screen.getAllByRole('checkbox')).toHaveLength(2);
   for(const id of retired) expect(screen.queryByText(id)).not.toBeInTheDocument();
   expect(screen.getByText('No saved tests yet.')).toBeInTheDocument();
   expect(screen.queryByRole('button',{name:'Cancel test'})).not.toBeInTheDocument();
   expect(screen.queryByRole('combobox',{name:'Saved results scope'})).not.toBeInTheDocument();
   expect(fetchMock).toHaveBeenCalledTimes(1);
 });

});
