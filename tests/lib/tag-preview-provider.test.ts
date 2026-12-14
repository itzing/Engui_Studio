import { afterEach, describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
vi.mock('@/lib/prisma',()=>({prisma:{}}));
vi.mock('@/lib/helperMode',()=>({ensureHelperMode:vi.fn()}));
const mocks=vi.hoisted(()=>({remote:vi.fn(),spawn:vi.fn()}));
vi.mock('@/lib/runpodHelper/client',()=>({remoteChat:mocks.remote}));
vi.mock('node:child_process',()=>({spawn:mocks.spawn}));
import { prepareVision, loadVisionModel, recognizeTagTest, parseTagTestResult } from '@/lib/tagPreview/provider';
import { ensureHelperMode } from '@/lib/helperMode';
import { parseDecisions, validateTagCount } from '@/lib/tagPreview/core';
const tag=(id:string)=>({id,name:'Synthetic shape',description:'Neutral geometry',source:'visual' as const,enabled:true,revision:1});
const config={baseUrl:'http://127.0.0.1:8013',model:'synthetic',apiKey:'',profileId:'joycaption-beta-one-8b'};
const result=(count=1)=>({version:2,decisions:Object.fromEntries(Array.from({length:count},(_,i)=>['T'+i,{visual:'yes',prompt:'not_checked'}])),metrics:{visualPasses:1,promptPasses:0,maxBatchTags:count,contextTokens:4096}});
afterEach(()=>{vi.unstubAllGlobals();mocks.remote.mockReset();mocks.spawn.mockReset();});
describe('shared adaptive tagging adapter',()=>{
 it.each(['{}','{"T0":"yes","extra":"yes"}','{"T0":"maybe"}','["yes"]','not-json','{"wrong":"yes"}'])('rejects malformed or out-of-dictionary responses %#',raw=>{expect(()=>parseDecisions(raw,1)).toThrow('INVALID_OUTPUT');});
 it('bounds total vocabulary without imposing an eight-tag batch',()=>{expect(()=>validateTagCount(Array.from({length:100},(_,i)=>tag(String(i))))).not.toThrow();expect(()=>validateTagCount(Array.from({length:101},(_,i)=>tag(String(i))))).toThrow('INPUT_TOO_LARGE');});
 it('sends an entire cloud test once and maps opaque IDs back without leaking real IDs',async()=>{
  const tags=Array.from({length:20},(_,i)=>tag('private-id-'+i));mocks.remote.mockResolvedValue({choices:[{finish_reason:'stop',message:{content:JSON.stringify(result(20))}}]});
  const reply=await recognizeTagTest({...config,provider:'runpod',context:{requestKey:'synthetic-run'}},tags,{image:'data:image/png;base64,c3ludGhldGlj'},new AbortController().signal);
  expect(mocks.remote).toHaveBeenCalledTimes(1);const [body,context,step]=mocks.remote.mock.calls[0];expect(body.operation).toBe('tag_test_v2');expect(body.tags).toHaveLength(20);expect(JSON.stringify(body)).not.toContain('private-id-');expect(step).toBe('tag-test-v2');expect(context.requestKey).toBe('synthetic-run');expect(reply.visual.size).toBe(20);
 });
 it('runs the same executor locally using private pipes, never arguments or log output',async()=>{
  const child:any=new EventEmitter();child.stdout=new EventEmitter();child.stdin=new EventEmitter();child.kill=vi.fn();
  child.stdin.end=vi.fn((input:string)=>{expect(JSON.parse(input).job.tags[0].id).toBe('T0');queueMicrotask(()=>{child.stdout.emit('data',Buffer.from(JSON.stringify({ok:true,result:result()})));child.emit('close',0);});});
  mocks.spawn.mockReturnValue(child);await recognizeTagTest(config,[tag('private-id')],{image:'data:image/png;base64,c3ludGhldGlj'},new AbortController().signal);
  expect(mocks.spawn.mock.calls[0][0]).toBe('python3');expect(mocks.spawn.mock.calls[0][1].join(' ')).not.toContain('private-id');expect(mocks.spawn.mock.calls[0][2].stdio).toEqual(['pipe','pipe','ignore']);
 });
 it('kills the local executor on cancellation',async()=>{
  const child:any=new EventEmitter();child.stdout=new EventEmitter();child.stdin=new EventEmitter();child.stdin.end=vi.fn();child.kill=vi.fn();mocks.spawn.mockReturnValue(child);
  const controller=new AbortController();const task=recognizeTagTest(config,[tag('x')],{prompt:'Shapes'},controller.signal);controller.abort();await expect(task).rejects.toThrow();expect(child.kill).toHaveBeenCalled();
 });
 it('keeps content out of transport errors and rejects incomplete results',async()=>{
  mocks.remote.mockRejectedValue(new Error('PRIVATE_SYNTHETIC_INPUT'));await expect(recognizeTagTest({...config,provider:'runpod'},[tag('x')],{image:'synthetic'},new AbortController().signal)).rejects.toThrow('MODEL_UNAVAILABLE');
  expect(()=>parseTagTestResult(result(),[tag('x'),tag('y')],{image:'synthetic'})).toThrow('INVALID_OUTPUT');
  expect(()=>parseTagTestResult(result(),[{...tag('x'),source:'prompt'}],{prompt:'Shapes'})).toThrow('INVALID_OUTPUT');
 });
 it('propagates safe context errors and never submits aborted tests',async()=>{
  mocks.remote.mockRejectedValue({code:'INPUT_TOO_LARGE'});await expect(recognizeTagTest({...config,provider:'runpod'},[tag('x')],{image:'synthetic'},new AbortController().signal)).rejects.toThrow('INPUT_TOO_LARGE');
  const controller=new AbortController();controller.abort();await expect(recognizeTagTest({...config,provider:'runpod'},[tag('x')],{image:'synthetic'},controller.signal)).rejects.toThrow();expect(mocks.remote).toHaveBeenCalledTimes(1);
 });
 it('allows cancellation during model startup without waiting for readiness',async()=>{
  vi.mocked(ensureHelperMode).mockReturnValueOnce(new Promise<void>(()=>{}));const controller=new AbortController();const started=prepareVision(controller.signal);controller.abort();await expect(started).rejects.toThrow('MODEL_UNAVAILABLE');
 });
});

describe('local model router protocol',()=>{
 it('uses the allowlisted model alias and waits for loaded status',async()=>{
   const fetch=vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({data:[{id:'synthetic',status:{value:'unloaded'}}]})))
    .mockResolvedValueOnce(new Response(JSON.stringify({success:true})))
    .mockResolvedValueOnce(new Response(JSON.stringify({data:[{id:'synthetic',status:{value:'loaded'}}]})));
   vi.stubGlobal('fetch',fetch);await loadVisionModel(config,new AbortController().signal);
   expect(fetch.mock.calls.map(c=>c[0])).toEqual(['http://127.0.0.1:8013/models','http://127.0.0.1:8013/models/load','http://127.0.0.1:8013/models']);
   expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({model:'synthetic'});
 });
 it('does not reload an already loaded model',async()=>{
   const fetch=vi.fn().mockResolvedValue(new Response(JSON.stringify({data:[{id:'synthetic',status:{value:'loaded'}}]})));
   vi.stubGlobal('fetch',fetch);await loadVisionModel(config,new AbortController().signal);expect(fetch).toHaveBeenCalledTimes(1);
 });
 it('sanitizes loading failures and respects cancellation',async()=>{
   const fetch=vi.fn().mockResolvedValue(new Response('PRIVATE_SYNTHETIC_DIAGNOSTIC',{status:500}));vi.stubGlobal('fetch',fetch);
   await expect(loadVisionModel(config,new AbortController().signal)).rejects.toThrow('MODEL_UNAVAILABLE');
   const controller=new AbortController();controller.abort();await expect(loadVisionModel(config,controller.signal)).rejects.toThrow();expect(fetch).toHaveBeenCalledTimes(1);
 });
 it('detects a failed child even while the router load request stays open',async()=>{
   let calls=0;
   const fetch=vi.fn().mockImplementation((url:string,options:RequestInit)=>{
     if(url.endsWith('/models/load'))return new Promise((_resolve,reject)=>options.signal?.addEventListener('abort',()=>reject(new Error('aborted')),{once:true}));
     calls++;return Promise.resolve(new Response(JSON.stringify({data:[{id:'synthetic',status:{value:'unloaded',failed:calls>1}}]})));
   });
   vi.stubGlobal('fetch',fetch);await expect(loadVisionModel(config,new AbortController().signal)).rejects.toThrow('MODEL_UNAVAILABLE');expect(calls).toBe(2);
 });

});
