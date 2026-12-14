import { afterEach, expect, it, vi } from 'vitest';
const mocks=vi.hoisted(()=>({remote:vi.fn(),prepare:vi.fn(),load:vi.fn()}));
vi.mock('@/lib/runpodHelper/client',()=>({remoteChat:mocks.remote}));
vi.mock('@/lib/tagPreview/provider',()=>({prepareVision:mocks.prepare,loadVisionModel:mocks.load}));
import { answerFrom, askBody, askCompletion } from '@/lib/askModel/provider';
const config={baseUrl:'http://127.0.0.1:8013',model:'synthetic',apiKey:''};
const completion=(content:unknown,finish_reason='stop')=>({choices:[{finish_reason,message:{content}}]});
afterEach(()=>{vi.unstubAllGlobals();vi.clearAllMocks();});
it('sends one encrypted cloud chat with only the question and image',async()=>{
 mocks.remote.mockResolvedValue(completion('A square.'));expect(await askCompletion({...config,provider:'runpod'},'What shape?','data:image/png;base64,c3ludGhldGlj','request-id',new AbortController().signal)).toBe('A square.');expect(mocks.remote).toHaveBeenCalledTimes(1);const [body,context,step]=mocks.remote.mock.calls[0];expect(body).toEqual(askBody('What shape?','data:image/png;base64,c3ludGhldGlj'));expect(body.messages).toHaveLength(2);expect(body.response_format).toBeUndefined();expect(context.requestKey).toBe('request-id');expect(step).toBe('ask-model-v1');expect(mocks.prepare).not.toHaveBeenCalled();
});
it.each(['',null,'x'.repeat(16001)])('rejects invalid answer',answer=>{expect(()=>answerFrom(completion(answer))).toThrow('INVALID_OUTPUT');});
it('rejects a truncated answer',()=>expect(()=>answerFrom(completion('Partial','length'))).toThrow('INVALID_OUTPUT'));
it('checks local context and passes only the actual final answer',async()=>{
 const responses=[{default_generation_settings:{n_ctx:4096}},{prompt:'Synthetic template'},{tokens:[1,2,3]},completion('A circle.')];const fetch=vi.fn().mockImplementation(()=>Promise.resolve(new Response(JSON.stringify(responses.shift()))));vi.stubGlobal('fetch',fetch);expect(await askCompletion(config,'What shape?','synthetic-image','id',new AbortController().signal)).toBe('A circle.');expect(mocks.prepare).toHaveBeenCalledTimes(1);expect(fetch).toHaveBeenCalledTimes(4);const body=JSON.parse(fetch.mock.calls[3][1].body);expect(body.cache_prompt).toBe(false);expect(body.chat_template_kwargs.enable_thinking).toBe(false);
});
it('rejects local context exhaustion before completion',async()=>{
 const responses=[{default_generation_settings:{n_ctx:4096}},{prompt:'Synthetic template'},{tokens:Array(2000).fill(1)}];const fetch=vi.fn().mockImplementation(()=>Promise.resolve(new Response(JSON.stringify(responses.shift()))));vi.stubGlobal('fetch',fetch);await expect(askCompletion(config,'What shape?','synthetic','id',new AbortController().signal)).rejects.toMatchObject({code:'INPUT_TOO_LARGE'});expect(fetch).toHaveBeenCalledTimes(3);
});
it('never sends an already cancelled request',async()=>{const c=new AbortController();c.abort();await expect(askCompletion(config,'Question','image','id',c.signal)).rejects.toBeDefined();expect(mocks.remote).not.toHaveBeenCalled();expect(mocks.prepare).not.toHaveBeenCalled();});
