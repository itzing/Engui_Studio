import { describe, it, expect } from 'vitest';
import { parseJoyTag, runJoyTag } from '@/lib/joytag/provider';
import { JOYTAG_REVISION } from '@/lib/joytag/types';
const valid = () => ({modelRevision:JOYTAG_REVISION,device:'cuda',inferenceMs:123.4,scores:Array.from({length:5813},(_,i)=>({tag:'label_'+i,score:i/5813}))});
describe('JoyTag GPU score contract',()=>{
 it('preserves every vocabulary score and sorts descending',()=>{const result=parseJoyTag(JSON.stringify(valid()));expect(result.scores).toHaveLength(5813);expect(result.scores[0].tag).toBe('label_5812');expect(result.scores.at(-1)).toEqual({tag:'label_0',score:0});});
 it.each(['cpu','unknown'])('rejects fallback device %s',(device)=>{expect(()=>parseJoyTag(JSON.stringify({...valid(),device}))).toThrow('INVALID_OUTPUT');});
 it('rejects partial, duplicate, malformed and wrong revision results',()=>{
  const partial=valid();partial.scores.pop();const duplicate=valid();duplicate.scores[1].tag=duplicate.scores[0].tag;
  const badScore=valid();badScore.scores[1].score=1.1;
  for(const item of [partial,duplicate,badScore,{...valid(),modelRevision:'changed'},{...valid(),inferenceMs:-1},{...valid(),scores:null}])expect(()=>parseJoyTag(JSON.stringify(item))).toThrow('INVALID_OUTPUT');
  expect(()=>parseJoyTag('not json')).toThrow('INVALID_OUTPUT');
 });
 it('rejects invalid media and already cancelled requests before launching a process',async()=>{
  await expect(runJoyTag('https://example.invalid/image',new AbortController().signal)).rejects.toThrow('MEDIA_UNAVAILABLE');
  const controller=new AbortController();controller.abort();await expect(runJoyTag('data:image/png;base64,eA==',controller.signal)).rejects.toBeDefined();
 });
});
