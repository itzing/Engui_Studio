import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('@/lib/prisma',()=>({prisma:{}}));
vi.mock('@/lib/helperMode',()=>({ensureHelperMode:vi.fn()}));
import { prepareVision, loadVisionModel, recognizeTags } from '@/lib/tagPreview/provider';
import { ensureHelperMode } from '@/lib/helperMode';
import { parseDecisions, tagChunks } from '@/lib/tagPreview/core';
const tag=(id:string)=>({id,name:'Synthetic shape',description:'Neutral geometry',source:'visual' as const,enabled:true,revision:1});
const config={baseUrl:'http://127.0.0.1:8013',model:'synthetic',apiKey:''};
afterEach(()=>vi.unstubAllGlobals());
describe('constrained tagging protocol',()=>{
 it.each(['{}','{"T0":"yes","extra":"yes"}','{"T0":"maybe"}','["yes"]','not-json','{"wrong":"yes"}'])('rejects malformed or out-of-dictionary responses %#',raw=>{expect(()=>parseDecisions(raw,1)).toThrow('INVALID_OUTPUT');});
 it('accepts only exact decisions and handles empty dictionaries',()=>{expect(parseDecisions('{"T0":"unclear","T1":"no"}',2)).toEqual(['unclear','no']);expect(tagChunks([])).toEqual([]);});
 it('chunks vocabulary within bounded input and rejects excessive count',()=>{expect(tagChunks(Array.from({length:17},(_,i)=>tag(String(i)))).map(c=>c.length)).toEqual([8,8,1]);expect(()=>tagChunks(Array.from({length:101},(_,i)=>tag(String(i))))).toThrow('INPUT_TOO_LARGE');});
 it('constrains output IDs and never mixes prompt into visual evidence',async()=>{
   const fetch=vi.fn().mockResolvedValue(new Response(JSON.stringify({choices:[{message:{content:'{"T0":"yes"}'},finish_reason:'stop'}]})));vi.stubGlobal('fetch',fetch);
   expect(await recognizeTags(config,[tag('private-id')],{image:'data:image/png;base64,synthetic'},new AbortController().signal)).toEqual(new Map([['private-id','yes']]));
   const body=JSON.parse(fetch.mock.calls[0][1].body);expect(body.response_format.json_schema.schema.additionalProperties).toBe(false);expect(body.response_format.json_schema.schema.required).toEqual(['T0']);expect(JSON.stringify(body)).not.toContain('private-id');expect(body.messages[1].content[1].type).toBe('image_url');expect(body.cache_prompt).toBe(false);
 });
 it('allows cancellation during model startup without waiting for readiness',async()=>{
   vi.mocked(ensureHelperMode).mockReturnValueOnce(new Promise<void>(()=>{}));const controller=new AbortController();const started=prepareVision(controller.signal);controller.abort();await expect(started).rejects.toThrow('MODEL_UNAVAILABLE');
 });
 it('does not leak model error bodies',async()=>{vi.stubGlobal('fetch',vi.fn().mockResolvedValue(new Response('PRIVATE_SYNTHETIC_INPUT',{status:500})));await expect(recognizeTags(config,[tag('t')],{prompt:'Safe shapes'},new AbortController().signal)).rejects.toThrow('MODEL_UNAVAILABLE');});
 it('rejects truncated output and honours cancellation',async()=>{
   const fetch=vi.fn().mockResolvedValue(new Response(JSON.stringify({choices:[{message:{content:'{"T0":"yes"}'},finish_reason:'length'}]})));vi.stubGlobal('fetch',fetch);
   await expect(recognizeTags(config,[tag('t')],{prompt:'Shapes'},new AbortController().signal)).rejects.toThrow('INVALID_OUTPUT');
   const controller=new AbortController();controller.abort();await expect(recognizeTags(config,[tag('t')],{prompt:'Shapes'},controller.signal)).rejects.toThrow();expect(fetch).toHaveBeenCalledTimes(1);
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
