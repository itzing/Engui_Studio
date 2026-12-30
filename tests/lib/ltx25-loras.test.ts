import { expect, it } from 'vitest';
import { ltx25GenerationSettings, ltx25LoraSelections, LTX25_LORAS } from '@/lib/models/ltx25Loras';
import { ltx25ValidationError } from '@/lib/models/ltx25';
import { sanitizeHydratedLoraParameterValues } from '@/lib/create/loraDraftSanitizer';
const base = { width: 768, height: 512, seed: 42, length: 121, frame_rate: 24 };
it('converts only baked slots while preserving old requests without LoRAs', () => {
 expect(ltx25GenerationSettings(base)).toEqual(base);
 const settings=ltx25GenerationSettings({...base,ltxLora1:'synthp',ltxLoraWeight1:'0.75',ltxLora2:'dr34ml4y-lt3x-v3',ltxLoraWeight2:-0.5});
 expect(settings).toEqual({...base,loras:[{id:'synthp',weight:0.75},{id:'dr34ml4y-lt3x-v3',weight:-0.5}]});
 expect(ltx25ValidationError('A cube moves',settings)).toBeNull();
});
it.each([[{id:'wan',weight:1}],[{id:'synthp',weight:NaN}],[{id:'synthp',weight:Infinity}],[{id:'synthp',weight:11}],[{id:'synthp',weight:1},{id:'synthp',weight:0.5}],[{id:'synthp',weight:1,url:'https://example.invalid/a'}]].map(loras => [loras] as const))('rejects invalid adapter selection before submission: %j', loras=>{
 expect(ltx25LoraSelections.safeParse(loras).success).toBe(false);
 expect(ltx25ValidationError('Move',{...base,loras})).toBeTruthy();
});
it('rejects blank and malformed selected weights rather than silently defaulting',()=>{
 for(const weight of ['', 'bad', null]) expect(ltx25ValidationError('Move',ltx25GenerationSettings({...base,ltxLora1:'synthp',ltxLoraWeight1:weight}))).toBeTruthy();
});
it('hydrates valid choices and clears unavailable baked IDs with linked weight',()=>{
 const paths=LTX25_LORAS.map(l=>l.id);
 const values={...base,ltxLora1:'synthp',ltxLoraWeight1:0.75};
 expect(sanitizeHydratedLoraParameterValues('ltx25',values,paths).changed).toBe(false);
 expect(sanitizeHydratedLoraParameterValues('ltx25',{...values,ltxLora2:'retired',ltxLoraWeight2:3},paths).parameterValues).toMatchObject({ltxLora1:'synthp',ltxLoraWeight1:0.75,ltxLora2:'',ltxLoraWeight2:1});
});

it.each(['0.6', '0,6', '.6', ',6', ' 0.6 '])('normalizes decimal UI draft %j to an exact numeric adapter weight', weight => {
 const settings = ltx25GenerationSettings({...base, ltxLora1: 'synthp', ltxLoraWeight1: weight});
 expect(settings).toMatchObject({loras: [{id: 'synthp', weight: 0.6}]});
 expect(ltx25ValidationError('A cube moves', settings)).toBeNull();
});
it.each(['-0.6', '-0,6', '-.6'])('preserves the sign of decimal UI draft %j', weight => {
 const settings = ltx25GenerationSettings({...base, ltxLora1: 'synthp', ltxLoraWeight1: weight});
 expect(settings).toMatchObject({loras: [{id: 'synthp', weight: -0.6}]});
 expect(ltx25ValidationError('A cube moves', settings)).toBeNull();
});
it.each(['.', '-', '-.', ',', ' ', '0,6.1', '0.6junk', '11', '-11'])('does not submit unfinished, malformed or out-of-range weight %j', weight => {
 expect(ltx25ValidationError('A cube moves', ltx25GenerationSettings({...base, ltxLora1: 'synthp', ltxLoraWeight1: weight}))).toBeTruthy();
});
