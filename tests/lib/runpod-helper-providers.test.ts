import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import sharp from 'sharp';
const calls=vi.hoisted(()=>({remote:vi.fn(),health:vi.fn(),image:vi.fn()}));
vi.mock('@/lib/runpodHelper/client',()=>({remoteChat:calls.remote}));
vi.mock('@/lib/runpodHelper/config',async original=>({...await original<Record<string,unknown>>(),testHelperConnection:calls.health}));
vi.mock('@/lib/tagPreview/media',()=>({previewImage:calls.image}));
import {getPromptHelperProvider} from '@/lib/promptHelper';
import {getVisionPromptHelperProvider} from '@/lib/visionPromptHelper';
const completion=(content:string)=>({choices:[{finish_reason:'stop',message:{content}}]});
beforeEach(()=>{calls.remote.mockReset().mockResolvedValue(completion('A blue circle on white.'));calls.health.mockReset().mockResolvedValue(undefined);vi.stubGlobal('fetch',vi.fn());});
afterEach(()=>vi.unstubAllGlobals());
describe('shared cloud model provider selection with synthetic inputs',()=>{
 it('routes Text Helper through the encrypted transport without requiring or changing local configuration',async()=>{
  const local={baseUrl:'http://127.0.0.1:8012',model:'synthetic-local'};
  const result=await getPromptHelperProvider({provider:'runpod',local},{requestKey:'text-request'}).improve({prompt:'A circle.',instruction:'Make it blue.'});
  expect(result.improvedPrompt).toBe('A blue circle on white.');expect(calls.remote).toHaveBeenCalledTimes(1);expect(calls.remote.mock.calls[0][1].requestKey).toBe('text-request');expect(calls.remote.mock.calls[0][2]).toBe('text-0');expect(fetch).not.toHaveBeenCalled();expect(local.model).toBe('synthetic-local');
 });
 it('uses the same selected model for vision and its text rewrite, with distinct durable steps',async()=>{
  const bytes=await sharp({create:{width:24,height:24,channels:3,background:'blue'}}).png().toBuffer();
  calls.remote.mockResolvedValueOnce(completion('subject: synthetic blue square')).mockResolvedValueOnce(completion('A blue square.'));
  const result=await getVisionPromptHelperProvider({provider:'runpod'},{requestKey:'vision-request'}).extractPrompt({imageDataUrl:'data:image/png;base64,'+bytes.toString('base64')});
  expect(result.prompt).toBe('A blue square.');expect(calls.remote).toHaveBeenCalledTimes(2);
  expect(calls.remote.mock.calls.map(c=>c[2])).toEqual(['vision-0','vision-1']);expect(calls.remote.mock.calls.every(c=>c[1].requestKey==='vision-request')).toBe(true);
  expect(JSON.stringify(calls.remote.mock.calls[0][0])).toContain('data:image/jpeg;base64,');expect(JSON.stringify(calls.remote.mock.calls[1][0])).not.toContain('image_url');expect(fetch).not.toHaveBeenCalled();
 });
 it('propagates cloud failure without falling back locally or sending again',async()=>{
  calls.remote.mockRejectedValue(new Error('SYNTHETIC_PROVIDER_FAILURE'));
  await expect(getPromptHelperProvider({provider:'runpod',local:{baseUrl:'http://127.0.0.1:8012',model:'local'}},{requestKey:'failure'}).improve({prompt:'Circle',instruction:'Blue'})).rejects.toThrow('SYNTHETIC_PROVIDER_FAILURE');expect(calls.remote).toHaveBeenCalledTimes(1);expect(fetch).not.toHaveBeenCalled();
 });
 it('keeps local inference available and cloud connectivity checks free of inference',async()=>{
  vi.mocked(fetch).mockResolvedValue(Response.json(completion('Synthetic local result.')));
  await getPromptHelperProvider({provider:'local',local:{baseUrl:'http://127.0.0.1:8012',model:'local'}}).improve({prompt:'Circle',instruction:'Blue'});expect(fetch).toHaveBeenCalledTimes(1);expect(calls.remote).not.toHaveBeenCalled();
  await getPromptHelperProvider({provider:'runpod'}).testConnection();await getVisionPromptHelperProvider({provider:'runpod'}).testConnection();expect(calls.health).toHaveBeenCalledTimes(2);expect(calls.remote).not.toHaveBeenCalled();
 });
});
