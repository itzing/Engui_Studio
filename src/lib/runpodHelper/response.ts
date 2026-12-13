import { remoteChat, type HelperContext, type ChatBody } from './client';
import { normalizeRemoteImage } from './providers';
export async function remoteResponse(body: Record<string,unknown>, context: HelperContext, step: string) {
  const messages=structuredClone(body.messages) as ChatBody['messages'];
  for(const message of messages) if(Array.isArray(message.content)) for(const part of message.content) if(part.type==='image_url') {
    const url=part.image_url?.url||'';
    part.image_url={url:await normalizeRemoteImage(url.startsWith('data:')?{imageDataUrl:url}:{imageUrl:url})};
  }
  const data=await remoteChat({messages,temperature:body.temperature as number,max_tokens:body.max_tokens as number,...(body.response_format ? {response_format:body.response_format}: {})},context,step);
  return {ok:true,status:200,json:async()=>data};
}
