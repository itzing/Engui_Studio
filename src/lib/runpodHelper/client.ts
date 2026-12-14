import { createHash, randomUUID } from 'node:crypto';
import { S3Client, PutObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import type { HelperRun } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { requireWorkspaceId } from '@/lib/workspaces/context';
import { buildInputStoragePath, storagePathToS3Key, createMediaEnvelope, createStructuredEnvelope, decryptStructuredEnvelope, type StructuredBinding, type StructuredEnvelope, type MediaInputDescriptor } from '@/lib/secureTransport';
import { HELPER_MODEL, HelperError, helperConfig, providerRequest, type HelperConfig } from './config';
export type ChatBody = { messages: Array<{ role: string; content: string | Array<{ type: string; text?: string; image_url?: { url: string } }> }>; temperature?: number; max_tokens?: number; response_format?: unknown };
export type TagTestBody = { operation: 'tag_test_v2'; tags: Array<{id: string; label: string; definition: string; source: 'visual' | 'prompt' | 'both'}>; image?: string; prompt?: string };
export type Completion = { choices: Array<{ finish_reason: string; message: { content: string } }> };
export type HelperContext = { requestKey: string; signal?: AbortSignal };
const TERMINAL = ['completed','failed','cancelled'];
const ACTIVE = ['preparing','submitting','submitted','cancel_requested','submission_unknown'];
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const binding = (row: HelperRun, direction: StructuredBinding['direction']): StructuredBinding => ({ job_id: row.id, attempt_id: row.attemptId, model_id: HELPER_MODEL, direction });
const storageIdentity = (config: HelperConfig) => digest(JSON.stringify([config.storage.endpoint,config.storage.bucket,config.storage.region]));
const storage = (config: HelperConfig) => new S3Client({ endpoint: config.storage.endpoint, region: config.storage.region, credentials: config.storage.credentials, forcePathStyle: true, maxAttempts: 2 });
export function helperContext(request: Request): HelperContext {
  const key = request.headers.get('x-helper-request-key') || randomUUID();
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(key)) throw new HelperError('INVALID_REQUEST_KEY',400);
  return { requestKey: key, signal: request.signal };
}
function result(config: HelperConfig, row: HelperRun, envelope: StructuredEnvelope): Completion {
  try {
    if (envelope?.v !== 1) throw new Error();
    const value = decryptStructuredEnvelope<{ status: string; completion?: Completion; error_code?: string }>(config.masterKey,envelope,binding(row,'endpoint_to_engui'));
    if (value.status !== 'completed') throw new HelperError(['INPUT_TOO_LARGE','INVALID_OUTPUT','TIMEOUT','MODEL_UNAVAILABLE','MEDIA_UNAVAILABLE'].includes(value.error_code || '') ? value.error_code! : 'MODEL_FAILED',502);
    const c = value.completion?.choices?.[0];
    if (!c || typeof c.message?.content !== 'string' || !c.message.content.length || c.message.content.length > 128000 || c.finish_reason !== 'stop') throw new Error();
    return { choices: [{ finish_reason: 'stop', message: { content: c.message.content } }] };
  } catch (error) { if (error instanceof HelperError) throw error; throw new HelperError('INVALID_SECURE_RESULT',502); }
}
async function cleanup(row: HelperRun, config: HelperConfig) {
  if (row.cleanupDone || !TERMINAL.includes(row.status)) return;
  if (row.storageIdentity !== storageIdentity(config)) return; // Never delete from a changed storage target.
  if (row.inputKey) {
    const expected = storagePathToS3Key(buildInputStoragePath(row.id,row.attemptId,'source_image.bin'));
    if (row.inputKey !== expected) return;
    await storage(config).send(new DeleteObjectCommand({ Bucket: config.storage.bucket, Key: row.inputKey }));
  }
  await prisma.helperRun.updateMany({ where: { id: row.id }, data: { cleanupDone: true } });
}
async function reconcile(row: HelperRun, config: HelperConfig) {
  if (TERMINAL.includes(row.status)) { await cleanup(row,config); return; }
  const age = Date.now()-row.createdAt.getTime();
  if (row.status === 'preparing' && age > 120000) {
    await prisma.helperRun.updateMany({ where: { id: row.id, status: 'preparing' }, data: { status: 'failed', errorCode: 'INTERRUPTED' } }); return;
  }
  if (row.status === 'submitting' && age > 60000) {
    await prisma.helperRun.updateMany({ where: { id: row.id, status: 'submitting' }, data: { status: 'submission_unknown', errorCode: 'SUBMISSION_UNKNOWN' } });
  }
  if (!row.remoteId) {
    // Acceptance is uncertain: never resubmit. Wait past provider TTL before removing ciphertext.
    if (Date.now() > row.expiresAt.getTime()) await prisma.helperRun.updateMany({ where: { id: row.id, status: { in: ACTIVE } }, data: { status: 'failed', errorCode: 'SUBMISSION_UNKNOWN' } });
    return;
  }
  const state = await providerRequest(config,row.endpointId,'status/'+encodeURIComponent(row.remoteId));
  if (state.id && state.id !== row.remoteId) throw new HelperError('INVALID_PROVIDER_RESPONSE',502);
  if (['COMPLETED','FAILED','CANCELLED','CANCELED','TIMED_OUT'].includes(state.status)) {
    let status = row.cancelledAt ? 'cancelled' : 'failed'; let errorCode: string | null = row.cancelledAt ? null : 'PROVIDER_FAILED'; let responseEnvelope: string | null = null;
    if (state.status === 'COMPLETED' && !row.cancelledAt) {
      try { result(config,row,state.output?.transport_result_secure); status='completed';errorCode=null;responseEnvelope=JSON.stringify(state.output.transport_result_secure); }
      catch (error) { errorCode=error instanceof HelperError ? error.code : 'INVALID_SECURE_RESULT'; }
    }
    await prisma.helperRun.updateMany({ where: { id: row.id, status: { in: ACTIVE }, cancelledAt: row.cancelledAt }, data: { status,errorCode,responseEnvelope } });
  } else if (row.cancelledAt || Date.now()>row.expiresAt.getTime()) {
    await providerRequest(config,row.endpointId,'cancel/'+encodeURIComponent(row.remoteId),{});
    await prisma.helperRun.updateMany({ where: { id: row.id, status: { in: ACTIVE } }, data: { status: 'cancel_requested', cancelledAt: row.cancelledAt || new Date(), errorCode: 'CANCEL_PENDING' } });
  }
}
let reconciliation: Promise<void> | undefined;
export function reconcileHelperRuns(): Promise<void> {
  if (reconciliation) return reconciliation;
  reconciliation = (async () => {
  try {
    const rows = await prisma.helperRun.findMany({ where: { OR: [{ status: { in: ACTIVE } },{ cleanupDone: false }] }, orderBy: { createdAt: 'asc' }, take: 100 });
    if (!rows.length) return;
    const config=await helperConfig();
    for (const row of rows) await reconcile(row,config).catch(()=>undefined);
    // Retain request identities for idempotency, but not encrypted helper responses indefinitely.
    await prisma.helperRun.updateMany({ where: { cleanupDone: true, updatedAt: { lt: new Date(Date.now()-86400000) }, responseEnvelope: { not: null } }, data: { responseEnvelope: null } });
  } catch { /* Fixed status codes only. No raw provider/DB errors or payload logging. */ }
  finally { reconciliation=undefined; }
  })();
  return reconciliation;
}
export function startHelperSupervisor() {
  const g=globalThis as typeof globalThis & { enguiHelperSupervisor?: ReturnType<typeof setInterval> };
  if (g.enguiHelperSupervisor) return;
  g.enguiHelperSupervisor=setInterval(()=>void reconcileHelperRuns(),3000);g.enguiHelperSupervisor.unref?.();
  void reconcileHelperRuns();
}
export async function cancelHelperGroup(workspaceId: string, parentKey: string) {
  await prisma.helperRun.updateMany({ where: { workspaceId,parentKey,status: { in: ACTIVE } },data:{cancelledAt:new Date()} });
  void reconcileHelperRuns();
}
export async function drainWorkspaceHelpers(workspaceId: string) {
  await prisma.helperRun.updateMany({ where: { workspaceId,status: { in: ACTIVE } },data:{cancelledAt:new Date()} });
  await reconcileHelperRuns();
  const count=await prisma.helperRun.count({where:{workspaceId,OR:[{status:{in:ACTIVE}},{cleanupDone:false}]}});
  if (count) return false;
  await prisma.helperRun.deleteMany({where:{workspaceId}});return true;
}
export async function remoteChat(body: ChatBody | TagTestBody, context: HelperContext, step: string): Promise<Completion> {
  const workspaceId=requireWorkspaceId();
  if (!await prisma.workspace.findFirst({ where:{id:workspaceId,lifecycle:'active'},select:{id:true} })) throw new HelperError('WORKSPACE_UNAVAILABLE',409);
  context.signal?.throwIfAborted();
  if (JSON.stringify(body).length > 36*1024*1024) throw new HelperError('INPUT_TOO_LARGE',400);
  const config=await helperConfig();
  const requestKey=digest(context.requestKey+':'+step),fingerprint=digest(JSON.stringify(body));
  let row=await prisma.helperRun.findFirst({where:{workspaceId,requestKey}});
  let created=false;
  if (!row) {
    try { row=await prisma.helperRun.create({data:{id:randomUUID(),workspaceId,requestKey,parentKey:context.requestKey,fingerprint,attemptId:randomUUID(),endpointId:config.endpointId,storageIdentity:storageIdentity(config),status:'preparing',expiresAt:new Date(Date.now()+40*60000)}});created=true; }
    catch { row=await prisma.helperRun.findFirst({where:{workspaceId,requestKey}});if(!row)throw new HelperError('JOURNAL_UNAVAILABLE'); }
  }
  if (row.fingerprint!==fingerprint) throw new HelperError('REQUEST_KEY_CONFLICT',409);
  const id=row.id;
  const cancel=async()=>{await prisma.helperRun.updateMany({where:{id,workspaceId,status:{in:ACTIVE}},data:{cancelledAt:new Date()}}).catch(()=>undefined);};
  const onAbort=()=>{void cancel();};
  context.signal?.addEventListener('abort',onAbort,{once:true});
  try {
    if (created) {
      let dispatched=false;
      try {
        const chat=structuredClone(body),media:MediaInputDescriptor[]=[];
        const imageParts: Array<{image_url?: {url: string}}> = 'operation' in chat
          ? (chat.image ? [{image_url: {url: chat.image}}] : [])
          : chat.messages.flatMap(message => Array.isArray(message.content) ? message.content.filter(part => part.type === 'image_url') : []);
        for (const part of imageParts) {
          if (media.length) throw new HelperError('IMAGE_LIMIT',400);
          const match=/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(part.image_url?.url || '');
          if (!match) throw new HelperError('INVALID_IMAGE',400);
          const bytes=Buffer.from(match[2],'base64');if(!bytes.length || bytes.length>25*1024*1024)throw new HelperError('INPUT_TOO_LARGE',400);
          const path=buildInputStoragePath(row.id,row.attemptId,'source_image.bin');
          const inputKey=storagePathToS3Key(path);
          await prisma.helperRun.update({where:{id},data:{inputKey}}); // Record before upload, including uncertain uploads.
          const encrypted=createMediaEnvelope(config.masterKey,{...binding(row,'engui_to_endpoint'),role:'source_image',kind:'image'},bytes);
          await storage(config).send(new PutObjectCommand({Bucket:config.storage.bucket,Key:inputKey,Body:encrypted.ciphertext,ContentType:'application/octet-stream'}));
          media.push({role:'source_image',kind:'image',mime:match[1],storage_path:path,envelope:encrypted.envelope});
          part.image_url={url:'engui://source_image'};
        }
        if ('operation' in chat && imageParts.length) chat.image = 'engui://source_image';
        if(JSON.stringify(chat).length>2*1024*1024)throw new HelperError('INPUT_TOO_LARGE',400);
        context.signal?.throwIfAborted();
        const claim=await prisma.helperRun.updateMany({where:{id,status:'preparing',cancelledAt:null},data:{status:'submitting'}});
        if(!claim.count)throw new HelperError('CANCELLED',409);
        dispatched=true;
        const receipt=await providerRequest(config,row.endpointId,'run',{input:{prompt_secure:createStructuredEnvelope(config.masterKey,binding(row,'engui_to_endpoint'),chat),media_inputs:media},policy:{executionTimeout:840000,ttl:900000}});
        if(typeof receipt.id!=='string' || !/^[a-zA-Z0-9_-]{1,160}$/.test(receipt.id))throw new HelperError('INVALID_PROVIDER_RESPONSE');
        await prisma.helperRun.update({where:{id},data:{remoteId:receipt.id,status:'submitted'}});
      } catch(error) {
        await prisma.helperRun.updateMany({where:{id,status:{in:['preparing','submitting']}},data:{status:dispatched?'submission_unknown':'failed',errorCode:dispatched?'SUBMISSION_UNKNOWN':error instanceof HelperError?error.code:'PREPARATION_FAILED'}}).catch(()=>undefined);
        throw new HelperError(dispatched?'SUBMISSION_UNKNOWN':error instanceof HelperError?error.code:'PREPARATION_FAILED');
      }
    }
    startHelperSupervisor();
    const deadline=Date.now()+16*60000;
    while(Date.now()<deadline) {
      if(context.signal?.aborted) { await cancel();throw new HelperError('CANCELLED',409); }
      await reconcileHelperRuns();
      row=await prisma.helperRun.findFirst({where:{id,workspaceId}});
      if(!row)throw new HelperError('JOURNAL_UNAVAILABLE');
      if(row.status==='completed') {if(!row.responseEnvelope)throw new HelperError('RESULT_EXPIRED',410);return result(config,row,JSON.parse(row.responseEnvelope));}
      if(['failed','cancelled','submission_unknown'].includes(row.status))throw new HelperError(row.errorCode||'CANCELLED');
      await new Promise(resolve=>setTimeout(resolve,1500));
    }
    await cancel();throw new HelperError('TIMEOUT');
  } finally { context.signal?.removeEventListener('abort',onAbort);void reconcileHelperRuns(); }
}
