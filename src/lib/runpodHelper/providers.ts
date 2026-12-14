import path from 'node:path';
import { prisma } from '@/lib/prisma';
import { requireWorkspaceId } from '@/lib/workspaces/context';
import { localContentPath } from '@/lib/workspaces/files';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { LocalPromptHelperProvider } from '@/lib/promptHelper/localProvider';
import { LocalVisionPromptHelperProvider } from '@/lib/visionPromptHelper/localProvider';
import type { VisionPromptHelperRequest } from '@/lib/visionPromptHelper/types';
import { previewImage } from '@/lib/visualInput/image';
import { remoteChat, type ChatBody, type HelperContext } from './client';
import { HELPER_ALIAS, HelperError, testHelperConnection } from './config';
export function transport(context: HelperContext, prefix: string) {
  let step=0;
  return (body: Record<string,unknown>) => remoteChat({ messages: body.messages as ChatBody['messages'],temperature:body.temperature as number,max_tokens:body.max_tokens as number,...(body.response_format ? {response_format:body.response_format}: {}) },context, prefix+'-'+step++);
}
export class RunpodPromptHelperProvider extends LocalPromptHelperProvider {
  constructor(context: HelperContext = {requestKey:randomUUID()}) { super({baseUrl:'http://unused.invalid',model:HELPER_ALIAS},transport(context,'text')); }
  async testConnection() { await testHelperConnection(); }
}
export class RunpodVisionPromptHelperProvider extends LocalVisionPromptHelperProvider {
  constructor(context: HelperContext = {requestKey:randomUUID()}) { super({baseUrl:'http://unused.invalid',model:HELPER_ALIAS},transport(context,'vision')); }
  async testConnection() { await testHelperConnection(); }
  async extractPrompt(request: VisionPromptHelperRequest) {
    const imageDataUrl = await normalizeRemoteImage(request);
    return super.extractPrompt({...request,imageUrl:undefined,imageDataUrl});
  }
}

export async function normalizeRemoteImage(request: VisionPromptHelperRequest): Promise<string> {
    let imageDataUrl: string;
    if(request.imageDataUrl) {
      if(request.imageDataUrl.length>36*1024*1024)throw new HelperError('INPUT_TOO_LARGE',400);
      const match=/^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(request.imageDataUrl);
      if(!match)throw new HelperError('INVALID_IMAGE',400);
      try {
        const bytes=Buffer.from(match[1],'base64');if(bytes.length>25*1024*1024)throw new Error();
        const image=sharp(bytes,{limitInputPixels:40_000_000});const meta=await image.metadata();
        if((meta.pages||1)!==1)throw new Error();
        const normalized=await image.rotate().resize(1536,1536,{fit:'inside',withoutEnlargement:true}).jpeg({quality:90}).toBuffer();
        imageDataUrl='data:image/jpeg;base64,'+normalized.toString('base64');
      } catch {throw new HelperError('INVALID_IMAGE',400);}
    } else {
      try {
        const url=request.imageUrl||'', workspaceId=requireWorkspaceId(), local=localContentPath(url);
        if(!local)throw new Error();
        const location='/'+path.relative(path.resolve(process.cwd(),'public'),local).split(path.sep).join('/');
        const registered=await prisma.workspaceFile.findFirst({where:{workspaceId,storageTarget:'local',location},select:{id:true}});
        const asset=registered||await prisma.galleryAsset.findFirst({where:{workspaceId,trashed:false,OR:[{originalUrl:{in:[url,location]}},{thumbnailUrl:{in:[url,location]}},{previewUrl:{in:[url,location]}}]},select:{id:true}});
        if(!asset)throw new Error();
        imageDataUrl=await previewImage(location);
      } catch {throw new HelperError('IMAGE_UNAVAILABLE',400);}
    }
    return imageDataUrl;
}
