// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
const studio=vi.hoisted(()=>({activeWorkspaceId:'test-a'}));
vi.mock('@/lib/context/StudioContext',()=>({useStudio:()=>studio}));
import MobileAskModel from '@/components/mobile/MobileAskModel';
import { chooseBrowserWorkspace } from '@/lib/workspaces/client';
const saved={id:'synthetic-run',modelKey:'qwen3-vl-32b-runpod',question:'Which shape?',answer:'A blue square.',status:'completed',errorCode:null,createdAt:'2026-12-14T00:00:00Z',durationMs:1200,stale:false};
let fetchMock:ReturnType<typeof vi.fn>;
const json=(run:unknown=null)=>new Response(JSON.stringify({success:true,run}));
const mount=()=>render(React.createElement(MobileAskModel,{kind:'gallery',targetId:'asset-a'}));
beforeEach(()=>{studio.activeWorkspaceId='test-a';chooseBrowserWorkspace('test-a');fetchMock=vi.fn().mockImplementation(()=>Promise.resolve(json()));vi.stubGlobal('fetch',fetchMock);});
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
const ready=()=>waitFor(()=>expect(screen.getByLabelText('Question')).toBeEnabled());
it('loads only saved state and posts no media URL or dictionary',async()=>{
 mount();await ready();expect(fetchMock).toHaveBeenCalledTimes(1);expect(screen.getByRole('button',{name:'Run'})).toBeDisabled();fireEvent.change(screen.getByLabelText('Question'),{target:{value:'Which shape?'}});fetchMock.mockResolvedValueOnce(json({...saved,status:'queued',answer:null}));fireEvent.click(screen.getByRole('button',{name:'Run'}));await screen.findByText(/Working in the background/);expect(Object.keys(JSON.parse(fetchMock.mock.calls[1][1].body)).sort()).toEqual(['modelKey','question','requestKey']);expect(screen.getByLabelText('Question')).toBeDisabled();
});
it('restores question model and literal answer after return',async()=>{
 fetchMock.mockResolvedValueOnce(json({...saved,answer:'<img src=x onerror=alert(1)> A square.'}));mount();await screen.findByLabelText('Answer');expect(screen.getByLabelText('Question')).toHaveValue(saved.question);expect(screen.getByLabelText('Ask model selection')).toHaveValue(saved.modelKey);expect(screen.getByLabelText('Answer').querySelector('img')).toBeNull();fireEvent.change(screen.getByLabelText('Question'),{target:{value:'New question'}});expect(screen.getByLabelText('Last model answer')).toHaveTextContent(saved.question);
});
it('cancels the persisted request',async()=>{
 fetchMock.mockResolvedValueOnce(json({...saved,status:'running',answer:null}));mount();const cancel=await screen.findByRole('button',{name:'Cancel'});fetchMock.mockResolvedValueOnce(json({...saved,status:'cancelled',answer:null}));fireEvent.click(cancel);await screen.findByText(/Cancelled. No tags/);expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({id:saved.id});
});
it('reuses request key after network failure and avoids double clicks',async()=>{
 mount();await ready();fireEvent.change(screen.getByLabelText('Question'),{target:{value:'Which shape?'}});fetchMock.mockRejectedValueOnce(new Error('offline'));fireEvent.click(screen.getByRole('button',{name:'Run'}));await screen.findByText(/Connection lost/);const first=JSON.parse(fetchMock.mock.calls[1][1].body);fetchMock.mockResolvedValueOnce(json(saved));fireEvent.click(screen.getByRole('button',{name:'Run'}));fireEvent.click(screen.getByRole('button',{name:'Run'}));await screen.findByLabelText('Answer');expect(fetchMock.mock.calls.filter(c=>c[1].method==='POST')).toHaveLength(2);expect(JSON.parse(fetchMock.mock.calls[2][1].body).requestKey).toBe(first.requestKey);
});
it('keeps job output states separate',async()=>{
 render(React.createElement(MobileAskModel,{kind:'jobs',targetId:'job-a',outputs:[{outputId:'output-1',type:'image'},{outputId:'output-2',type:'image'}]}));await ready();expect(fetchMock.mock.calls[0][0]).toContain('/jobs/job-a?outputId=output-1');fetchMock.mockResolvedValueOnce(json(saved));fireEvent.change(screen.getByLabelText('Ask model output'),{target:{value:'output-2'}});await screen.findByLabelText('Answer');expect(fetchMock.mock.calls[1][0]).toContain('outputId=output-2');
});
it('discards late results after workspace change',async()=>{
 let release!:(r:Response)=>void;fetchMock.mockReturnValueOnce(new Promise<Response>(r=>{release=r;}));const view=mount();studio.activeWorkspaceId='test-b';chooseBrowserWorkspace('test-b');view.rerender(React.createElement(MobileAskModel,{kind:'gallery',targetId:'asset-a'}));await ready();release(json(saved));await waitFor(()=>expect(screen.queryByLabelText('Answer')).toBeNull());expect(screen.getByLabelText('Question')).toHaveValue('');
});
it('never exposes raw provider errors',async()=>{mount();await ready();fireEvent.change(screen.getByLabelText('Question'),{target:{value:'Which shape?'}});fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({success:false,code:'MODEL_UNAVAILABLE',error:'PRIVATE_MODEL_BODY'}),{status:500}));fireEvent.click(screen.getByRole('button',{name:'Run'}));await screen.findByText(/selected model is unavailable/);expect(screen.queryByText('PRIVATE_MODEL_BODY')).toBeNull();});
