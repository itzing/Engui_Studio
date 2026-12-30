import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockPrisma } = vi.hoisted(() => ({
  mockPrisma: {
    workspace: { findUnique: vi.fn(async()=>({id:"fixture-ws",userId:"user-with-settings",lifecycle:"active",revision:1})) },
    job: {
      findUnique: vi.fn(),
    },
  },
}));

vi.mock('@/lib/prisma', () => ({
  prisma: mockPrisma,
}));

// These tests exercise payload composition inside a real validated workspace route.
// Activity lease persistence is unrelated to the payload and is tested separately.
vi.mock('@/lib/workspaces/activity',()=>({withWorkspaceActivity:(_ws:any,_label:any,work:any)=>work()}));
const scopedRequest=(url:string,init:RequestInit={})=>new Request(url,{...init,headers:{...(init.headers||{}),'X-Workspace-Id':'fixture-ws'}});

import { POST } from '@/app/api/jobs/[id]/reuse/route';

describe('job reuse route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('builds image-only WAN22 img2vid payloads for job image outputs', async () => {
    mockPrisma.job.findUnique.mockResolvedValue({
      id: 'job-1',
      type: 'image',
      prompt: 'source image prompt should not replace video prompt',
      resultUrl: '/generations/job-output.png',
      modelId: 'z-image',
      endpointId: 'z-image',
      options: JSON.stringify({
        prompt: 'snapshot prompt should not replace video prompt',
        modelId: 'z-image',
        width: 1536,
        height: 1024,
        seed: 1234,
        image_path: '/generations/source-input.png',
      }),
    });

    const response = await POST(scopedRequest('http://localhost/api/jobs/job-1/reuse', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'img2vid', outputId: 'output-1' }),
    }) as any, {
      params: Promise.resolve({ id: 'job-1' }),
    });
    const json = await response.json();

    expect(response.status).toBe(200);
    expect(json.payload).toEqual({
      action: 'img2vid',
      type: 'video',
      modelId: 'wan22',
      prompt: '',
      imageInputPath: '/generations/job-output.png',
      sourceImageGenerationSnapshot: {
        prompt: 'source image prompt should not replace video prompt',
        modelId: 'z-image',
        endpointId: 'z-image',
        width: 1536,
        height: 1024,
        seed: 1234,
        image_path: '/generations/source-input.png',
      },
      preserveVideoDraftFields: true,
      options: {
        image_path: '/generations/job-output.png',
      },
    });
  });

  it('builds txt2img payloads for video jobs from source image metadata', async () => {
    mockPrisma.job.findUnique.mockResolvedValue({
      id: 'video-job-1',
      type: 'video',
      prompt: 'video prompt',
      resultUrl: '/generations/video-output.mp4',
      modelId: 'wan22',
      endpointId: 'wan22',
      options: JSON.stringify({
        sourceImageGenerationSnapshot: {
          prompt: 'original image prompt',
          modelId: 'z-image',
          endpointId: 'z-image',
          width: 1024,
          height: 1024,
          seed: 99,
          image_path: '/generations/init.png',
          use_controlnet: true,
          task_type: 'image_to_image',
        },
      }),
    });

    const response = await POST(scopedRequest('http://localhost/api/jobs/video-job-1/reuse', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'txt2img', outputId: 'output-1' }),
    }) as any, {
      params: Promise.resolve({ id: 'video-job-1' }),
    });
    const json = await response.json();

    expect(response.status).toBe(200);
    expect(json.payload).toMatchObject({
      action: 'txt2img',
      type: 'image',
      modelId: 'z-image',
      prompt: 'original image prompt',
      options: {
        width: 1024,
        height: 1024,
        seed: 99,
        use_controlnet: false,
        task_type: '',
      },
    });
    expect(json.payload.options.image_path).toBeUndefined();
  });

  it('builds T2V payloads for WAN22 T2V video jobs from saved metadata', async () => {
    mockPrisma.job.findUnique.mockResolvedValue({
      id: 't2v-job-1',
      type: 'video',
      prompt: 'wide dolly shot',
      resultUrl: '/generations/t2v-output.mp4',
      modelId: 'wan22-t2v',
      endpointId: 'wan22-t2v',
      options: JSON.stringify({
        prompt: 'old prompt',
        modelId: 'wan22-t2v',
        endpointId: 'wan22-t2v',
        width: 832,
        height: 480,
        seed: 98765,
        randomizeSeed: true,
        cfg: 1,
        steps: 4,
        length: 81,
        video_path: '/generations/t2v-output.mp4',
        image_path: '/generations/should-not-carry.png',
      }),
    });

    const response = await POST(scopedRequest('http://localhost/api/jobs/t2v-job-1/reuse', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'txt2vid', outputId: 'output-1' }),
    }) as any, {
      params: Promise.resolve({ id: 't2v-job-1' }),
    });
    const json = await response.json();

    expect(response.status).toBe(200);
    expect(json.payload).toMatchObject({
      action: 'txt2vid',
      type: 'video',
      modelId: 'wan22-t2v',
      prompt: 'wide dolly shot',
      options: {
        width: 832,
        height: 480,
        seed: 98765,
        randomizeSeed: true,
        cfg: 1,
        steps: 4,
        length: 81,
      },
    });
    expect(json.payload.options.image_path).toBeUndefined();
    expect(json.payload.options.video_path).toBeUndefined();
  });

  it('ignores prompt overrides for video job txt2img payloads', async () => {
    mockPrisma.job.findUnique.mockResolvedValue({
      id: 'video-job-1',
      type: 'video',
      prompt: 'video prompt',
      resultUrl: '/generations/video-output.mp4',
      modelId: 'wan22',
      endpointId: 'wan22',
      options: JSON.stringify({
        sourceImageGenerationSnapshot: {
          prompt: 'original image prompt',
          modelId: 'z-image',
          endpointId: 'z-image',
          width: 1024,
          height: 1024,
        },
      }),
    });

    const response = await POST(scopedRequest('http://localhost/api/jobs/video-job-1/reuse', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'txt2img',
        outputId: 'output-1',
        promptOverride: 'video prompt should not win',
      }),
    }) as any, {
      params: Promise.resolve({ id: 'video-job-1' }),
    });
    const json = await response.json();

    expect(response.status).toBe(200);
    expect(json.payload.prompt).toBe('original image prompt');
  });

  it('uses selected prompt override for job txt2img payloads', async () => {
    mockPrisma.job.findUnique.mockResolvedValue({
      id: 'job-1',
      type: 'image',
      prompt: 'portrait, {hairColor}',
      resultUrl: '/generations/job-output.png',
      modelId: 'z-image',
      endpointId: 'z-image',
      options: JSON.stringify({
        prompt: 'portrait, {hairColor}',
        promptTemplate: 'portrait, {hairColor}',
        resolvedPrompt: 'portrait, blonde hair',
        modelId: 'z-image',
        width: 1024,
      }),
    });

    const response = await POST(scopedRequest('http://localhost/api/jobs/job-1/reuse', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'txt2img', outputId: 'output-1', promptOverride: 'portrait, blonde hair' }),
    }) as any, {
      params: Promise.resolve({ id: 'job-1' }),
    });
    const json = await response.json();

    expect(response.status).toBe(200);
    expect(json.payload).toMatchObject({
      action: 'txt2img',
      type: 'image',
      modelId: 'z-image',
      prompt: 'portrait, blonde hair',
      options: {
        width: 1024,
        use_controlnet: false,
        task_type: '',
      },
    });
  });

  it('preserves randomize seed for image job txt2img payloads', async () => {
    mockPrisma.job.findUnique.mockResolvedValue({
      id: 'job-random',
      type: 'image',
      prompt: 'randomized source prompt',
      resultUrl: '/generations/job-output.png',
      modelId: 'z-image',
      endpointId: 'z-image',
      options: JSON.stringify({
        prompt: 'randomized source prompt',
        modelId: 'z-image',
        width: 1024,
        height: 1024,
        seed: 2088649868,
        randomizeSeed: true,
        use_controlnet: false,
      }),
    });

    const response = await POST(scopedRequest('http://localhost/api/jobs/job-random/reuse', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'txt2img', outputId: 'output-1' }),
    }) as any, {
      params: Promise.resolve({ id: 'job-random' }),
    });
    const json = await response.json();

    expect(response.status).toBe(200);
    expect(json.payload).toMatchObject({
      action: 'txt2img',
      type: 'image',
      modelId: 'z-image',
      prompt: 'randomized source prompt',
      options: {
        seed: 2088649868,
        randomizeSeed: true,
        use_controlnet: false,
      },
    });
  });
});


it.each(['img2img','txt2img'])('Krea2 %s reuse explicitly selects mode and preserves denoise/LoRA',async(action)=>{
 const snapshot={prompt:'A cube',modelId:'krea2-turbo',task_type:'image_to_image',denoise:.45,seed:42,lora:[['style.safetensors',.8]]};
 mockPrisma.job.findUnique.mockResolvedValue({id:'krea-job',type:'image',status:'completed',modelId:'krea2-turbo',prompt:'A cube',resultUrl:'/generations/krea.png',options:JSON.stringify(snapshot)});
 const response=await POST(scopedRequest('http://localhost/api/jobs/krea-job/reuse',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,outputId:'output-1'})}) as any,{params:Promise.resolve({id:'krea-job'})});
 expect(response.status).toBe(200);const {payload}=await response.json();
 expect(payload.modelId).toBe('krea2-turbo');expect(payload.options).toMatchObject({denoise:.45,seed:42,lora:[['style.safetensors',.8]],task_type:action==='img2img'?'image_to_image':''});
 expect(payload.options).not.toHaveProperty('use_controlnet');
 if(action==='img2img')expect(payload.imageInputPath).toBe('/generations/krea.png');else expect(payload.options).not.toHaveProperty('image_path');
});

it.each(['image', 'video'])('routes %s to explicit LTX without changing the WAN default', async type => {
 const snapshot = {modelId:type==='video'?'ltx25':'krea2-turbo',prompt:'Synthetic blue cube',width:832,height:512,length:49,frame_rate:24,seed:42,ltxLora1:'synthp',ltxLoraWeight1:0.6};
 mockPrisma.job.findUnique.mockResolvedValue({id:'fixture',workspaceId:'fixture-ws',type,modelId:snapshot.modelId,prompt:snapshot.prompt,resultUrl:'/synthetic/output.'+(type==='image'?'png':'mp4'),originalUrl:'/synthetic/output.'+(type==='image'?'png':'mp4'),thumbnailUrl:'/synthetic/cover.png',imageInputPath:type==='video'?'/synthetic/input.png':null,options:JSON.stringify(snapshot),generationSnapshot:JSON.stringify({...snapshot,...(type==='video'?{imageInputPath:'/synthetic/input.png'}:{})})});
 const response=await POST(scopedRequest('http://localhost/api/jobs/fixture/reuse',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'img2vid',targetModelId:'ltx25'})}) as any,{params:Promise.resolve({id:'fixture'})});
 expect(response.status).toBe(200);const data=await response.json();
 expect(data.payload.modelId).toBe('ltx25');expect(data.payload.preserveVideoDraftFields).toBe(type==='image');
 expect(data.payload.imageInputPath).toBe(type==='image'?'/synthetic/output.png':'/synthetic/input.png');
 if(type==='video')expect(data.payload.options).toMatchObject({ltxLora1:'synthp',ltxLoraWeight1:0.6,length:49});
});
it.each([{action:'img2vid',targetModelId:'unknown'},{action:'txt2img',targetModelId:'ltx25'}])('rejects invalid I2V destination requests %j',async body=>{
 const response=await POST(scopedRequest('http://localhost/api/jobs/fixture/reuse',{method:'POST',body:JSON.stringify(body)}) as any,{params:Promise.resolve({id:'fixture'})});expect(response.status).toBe(400);
});
