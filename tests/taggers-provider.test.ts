import { describe, it, expect } from 'vitest';
import { parseTagger as parse, runTagger } from '@/lib/taggers/provider';
import { tagger } from '@/lib/taggers/types';
const parseTagger = (text:string) => parse(text,'swinv2');
const valid = () => ({modelRevision:tagger('swinv2')!.revision,device:'cuda',inferenceMs:123.4,scores:Array.from({length:10861},(_,i)=>({tag:'label_'+i,score:i/10861}))});
describe('WD SwinV2 GPU score contract',()=>{
 it('preserves every vocabulary score and sorts descending',()=>{const result=parseTagger(JSON.stringify(valid()));expect(result.scores).toHaveLength(10861);expect(result.scores[0].tag).toBe('label_10860');expect(result.scores.at(-1)).toEqual({tag:'label_0',score:0});});
 it.each(['cpu','unknown'])('rejects fallback device %s',(device)=>{expect(()=>parseTagger(JSON.stringify({...valid(),device}))).toThrow('INVALID_OUTPUT');});
 it('rejects partial, duplicate, malformed and wrong revision results',()=>{
  const partial=valid();partial.scores.pop();const duplicate=valid();duplicate.scores[1].tag=duplicate.scores[0].tag;
  const badScore=valid();badScore.scores[1].score=1.1;
  for(const item of [partial,duplicate,badScore,{...valid(),modelRevision:'changed'},{...valid(),inferenceMs:-1},{...valid(),scores:null}])expect(()=>parseTagger(JSON.stringify(item))).toThrow('INVALID_OUTPUT');
  expect(()=>parseTagger('not json')).toThrow('INVALID_OUTPUT');
 });
 it('rejects invalid media and already cancelled requests before launching a process',async()=>{
  await expect(runTagger('https://example.invalid/image',new AbortController().signal,'swinv2')).rejects.toThrow('MEDIA_UNAVAILABLE');
  const controller=new AbortController();controller.abort();await expect(runTagger('data:image/png;base64,eA==',controller.signal,'swinv2')).rejects.toBeDefined();
 });
});

it('validates the separate EVA02 vocabulary and revision',()=>{
 const result={...valid(),modelRevision:tagger('eva02')!.revision,scores:Array.from({length:10861},(_,i)=>({tag:'label_'+i,score:0.5,category:'general'}))};
 expect(parse(JSON.stringify(result),'eva02').scores).toHaveLength(10861);
 expect(()=>parse(JSON.stringify(result),'swinv2')).toThrow('INVALID_OUTPUT');
 result.scores[0].category='invalid';expect(()=>parse(JSON.stringify(result),'eva02')).toThrow('INVALID_OUTPUT');
});
