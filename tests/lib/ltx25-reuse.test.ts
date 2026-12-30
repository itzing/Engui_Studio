import { expect, it } from 'vitest';
import { buildLtx25ReusePayload } from '@/lib/create/ltx25Reuse';

it('sends an original photo without importing image-model controls into LTX', () => {
 const source = { modelId: 'krea2-turbo', prompt: 'Synthetic blue cube', width: 1024, lora: 'image-only' };
 const result = buildLtx25ReusePayload('image', '/synthetic/original.png', source);
 expect(result).toMatchObject({ modelId: 'ltx25', prompt: '', imageInputPath: '/synthetic/original.png', preserveVideoDraftFields: true, sourceImageGenerationSnapshot: source });
 expect(result.options).not.toHaveProperty('width'); expect(result.options).not.toHaveProperty('lora');
});
it('restores LTX metadata, both adapters, signed decimals and the original source instead of the video', () => {
 const snapshot = {modelId: 'ltx25', prompt: 'Stored combined prompt', inputVideoPrompt: 'Slide slowly', addPrompt: true, width: 832, height: 512, length: 49, frame_rate: 24, seed: 42, randomizeSeed: true, ltxLora1: 'synthp', ltxLoraWeight1: '0,6', ltxLora2: 'dr34ml4y-lt3x-v3', ltxLoraWeight2: '-0.25', sourceImageGenerationSnapshot: {prompt: 'Blue cube'}, video_path: '/synthetic/result.mp4', lora_high_1: 'wan-only'};
 const result = buildLtx25ReusePayload('video', '/synthetic/result.mp4', snapshot, '/synthetic/input.png');
 expect(result).toMatchObject({modelId:'ltx25', preserveVideoDraftFields:false, imageInputPath:'/synthetic/input.png', options:{width:832,height:512,length:49,seed:42,randomizeSeed:true,addPrompt:true,inputVideoPrompt:'Slide slowly',ltxLoraWeight1:'0,6',ltxLoraWeight2:'-0.25'}});
 expect(result.options).not.toHaveProperty('video_path');expect(result.options).not.toHaveProperty('lora_high_1');
});
it('maps canonical adapter metadata and clears absent historical selections', () => {
 const result = buildLtx25ReusePayload('video','/synthetic/v.mp4',{modelId:'ltx25',loras:[{id:'synthp',weight:0.6}]});
 expect(result.options).toMatchObject({ltxLora1:'synthp',ltxLoraWeight1:0.6,ltxLora2:'',ltxLoraWeight2:1});
 const empty = buildLtx25ReusePayload('video','/synthetic/v.mp4',{modelId:'ltx25'});
 expect(empty.options).toMatchObject({ltxLora1:'',ltxLora2:''});expect(empty.imageInputPath).toBe('');
});
it('uses a WAN source image without copying WAN settings or replacing the current LTX draft', () => {
 const result = buildLtx25ReusePayload('video','/synthetic/wan.mp4',{modelId:'wan22',length:80,width:832,height:480,lora_high_1:'wan-only',sourceImageGenerationSnapshot:{imageInputPath:'/synthetic/input.png'}});
 expect(result).toMatchObject({preserveVideoDraftFields:true,imageInputPath:'/synthetic/input.png',prompt:''});
 expect(result.options).not.toHaveProperty('length');expect(result.options).not.toHaveProperty('lora_high_1');
});
