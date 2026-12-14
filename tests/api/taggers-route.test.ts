import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
const mocks = vi.hoisted(() => ({ image: vi.fn(), complete: vi.fn() }));
vi.mock('@/lib/visualInput/media', () => ({ prepareVisualInput: mocks.image }));
vi.mock('@/lib/taggers/provider', () => ({ runTagger: mocks.complete }));
let db: PrismaClient, dir: string, routes: typeof import('@/app/api/mobile/taggers/[kind]/[targetId]/route');
const wa='joy-a', wb='joy-b';
const result={modelRevision:'synthetic',device:'cuda',inferenceMs:123,scores:[{tag:'blue_square',score:0.9},{tag:'circle',score:0.1}]};
const runtime=()=>(globalThis as any).enguiTaggerRuntime;
const settle=async()=>{await runtime()?.task;};
const call=(method:'GET'|'POST'|'DELETE',kind='gallery',targetId='asset-a',body?:unknown,workspace:string|null=wa,outputId='')=>routes[method](new Request(`http://localhost/api/mobile/taggers/${kind}/${targetId}${outputId?'?outputId='+outputId:''}`,{method,headers:{...(workspace?{'x-workspace-id':workspace}:{}),...(body?{'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})}),{params:Promise.resolve({kind,targetId})});
const payload=(key=randomUUID())=>({requestKey:key,models:['swinv2']});
const get=async(kind='gallery',id='asset-a',output='')=>(await (await call('GET',kind,id,undefined,wa,output)).json()).run;
beforeAll(async()=>{
 dir=mkdtempSync(path.join(tmpdir(),'engui-joy-test-'));const url='file:'+path.join(dir,'test.db');const schema=path.join(dir,'schema.prisma');writeFileSync(schema,readFileSync('prisma/schema.prisma','utf8').replace('file:./db/database.db',url));
 execFileSync(process.execPath,['node_modules/prisma/build/index.js','db','push','--schema',schema,'--skip-generate'],{stdio:'pipe'});process.env.ENGUI_DATABASE_URL=url;db=(await import('@/lib/prisma')).prisma;routes=await import('@/app/api/mobile/taggers/[kind]/[targetId]/route');
 for(const id of [wa,wb])await db.workspace.create({data:{id,userId:'user-with-settings',name:id}});
},60000);
beforeEach(async()=>{
 await settle();await db.joyTagRun.deleteMany({});await db.galleryAsset.deleteMany({});await db.job.deleteMany({});
 for(const [id,workspaceId,type]of [['asset-a',wa,'image'],['asset-b',wb,'image'],['video-a',wa,'video']])await db.galleryAsset.create({data:{id,workspaceId,type,originalUrl:'/uploads/'+id,thumbnailUrl:'/uploads/cover.png',contentHash:id,generationSnapshot:'{"prompt":"NEVER_SEND_GENERATION_PROMPT"}',userTags:'["manual"]'}});
 for(const [id,workspaceId,type]of [['job-a',wa,'image'],['job-b',wb,'image'],['job-video',wa,'video']])await db.job.create({data:{id,workspaceId,userId:'user-with-settings',type,status:'completed',prompt:'NEVER_SEND_GENERATION_PROMPT',resultUrl:'/results/one.png',options:JSON.stringify({images:['/results/two.png'],prompt:'PRIVATE_SAVED_PROMPT'})}});
 mocks.image.mockReset().mockResolvedValue('data:image/png;base64,c3ludGhldGlj');mocks.complete.mockReset().mockResolvedValue(result);
});
afterAll(async()=>{await settle();await db?.$disconnect();await (globalThis as any).enguiAuditPrisma?.$disconnect();delete process.env.ENGUI_DATABASE_URL;if(dir)rmSync(dir,{recursive:true,force:true});});
describe('standalone private mobile WD SwinV2',()=>{
 it('persists raw scores without dictionary use, tag writes or prompt evidence',async()=>{
  const before=await db.galleryAsset.findUnique({where:{id:'asset-a'}});const response=await call('POST','gallery','asset-a',payload());expect(response.status).toBe(202);await settle();expect(await get()).toMatchObject({status:'completed',models:[{modelKey:'swinv2',status:'completed',result}]});expect(await db.galleryAsset.findUnique({where:{id:'asset-a'}})).toEqual(before);expect(await db.tagDefinition.count()).toBe(0);
  expect(mocks.complete.mock.calls[0][0]).toBe('data:image/png;base64,c3ludGhldGlj');expect(mocks.complete.mock.calls[0]).toHaveLength(3);expect(JSON.stringify(mocks.complete.mock.calls)).not.toContain('NEVER_SEND');
  expect((await call('GET')).headers.get('cache-control')).toBe('private, no-store');
 });
 it('checks a selected job output without creating gallery entries',async()=>{
  const count=await db.galleryAsset.count();expect((await call('POST','jobs','job-a',payload(),wa,'output-2')).status).toBe(202);await settle();expect(mocks.image.mock.calls[0].slice(0,2)).toEqual(['/results/two.png',false]);expect(await db.galleryAsset.count()).toBe(count);expect((await get('jobs','job-a','output-2')).models[0].result).toEqual(result);expect(await get('jobs','job-a','output-1')).toBeNull();
 });
 it('uses the saved gallery cover and a private job first frame',async()=>{
  await call('POST','gallery','video-a',payload());await settle();expect(mocks.image.mock.calls[0].slice(0,2)).toEqual(['/uploads/cover.png',false]);await call('POST','jobs','job-video',payload(),wa,'output-1');await settle();expect(mocks.image.mock.calls[1].slice(0,2)).toEqual(['/results/one.png',true]);
 });
 it('requires workspace and rejects foreign/trashed/uncompleted/missing outputs',async()=>{
  expect((await call('GET','gallery','asset-a',undefined,null)).status).toBe(400);expect((await call('GET','gallery','asset-b')).status).toBe(404);expect((await call('POST','jobs','job-b',payload(),wa,'output-1')).status).toBe(404);
  expect((await call('POST','jobs','job-a',payload(),wa,'output-9')).status).toBe(404);await db.job.update({where:{id:'job-a'},data:{status:'processing'}});expect((await call('POST','jobs','job-a',payload(),wa,'output-1')).status).toBe(404);await db.galleryAsset.update({where:{id:'asset-a'},data:{trashed:true}});expect((await call('POST','gallery','asset-a',payload())).status).toBe(404);expect(mocks.complete).not.toHaveBeenCalled();
 });
 it('rejects caller-supplied media, questions and model keys',async()=>{
  for(const body of [{},{...payload(),question:'test'},{...payload(),modelKey:'cloud'},{...payload(),imageUrl:'https://example.com'},{...payload(),messages:[]}])expect((await call('POST','gallery','asset-a',body)).status).toBe(400);
  expect(mocks.complete).not.toHaveBeenCalled();
 });
 it('deduplicates retries, rejects cross-target key reuse and saves latest run',async()=>{
  const body=payload();await call('POST','gallery','asset-a',body);await settle();const first=await get();await call('POST','gallery','asset-a',body);await settle();expect(mocks.complete).toHaveBeenCalledTimes(1);expect((await get()).id).toBe(first.id);expect((await call('POST','gallery','video-a',body)).status).toBe(409);await call('POST','gallery','asset-a',payload());await settle();expect((await get()).id).not.toBe(first.id);
 });
 it('keeps state on navigation and prevents late completion after explicit cancellation',async()=>{
  let release!:(v:unknown)=>void;mocks.complete.mockImplementation(()=>new Promise(resolve=>{release=resolve;}));await call('POST','gallery','asset-a',payload());
  await vi.waitFor(()=>expect(mocks.complete).toHaveBeenCalled());const row=await get();expect(row.status).toBe('running');expect((await call('POST','gallery','video-a',payload())).status).toBe(409);
  expect((await call('DELETE','gallery','asset-a',{id:row.id},wb)).status).toBe(404);await call('DELETE','gallery','asset-a',{id:row.id});expect(mocks.complete.mock.calls[0][1].aborted).toBe(true);release(result);await settle();expect(await get()).toMatchObject({status:'cancelled',models:[{status:'cancelled',result:null}]});
 });
 it('recovers interrupted runs without automatically submitting again',async()=>{
  await call('POST','gallery','asset-a',payload());await settle();const row=await get();await db.joyTagRun.update({where:{id:row.id},data:{status:'running',instanceId:'old-server',resultJson:null}});expect(await get()).toMatchObject({status:'failed',errorCode:'INTERRUPTED'});expect(mocks.complete).toHaveBeenCalledTimes(1);
 });
 it('sanitizes failures and marks changed sources',async()=>{
  mocks.complete.mockRejectedValueOnce(new Error('PRIVATE_RAW_MODEL_BODY'));await call('POST','gallery','asset-a',payload());await settle();expect(await get()).toMatchObject({status:'failed',errorCode:'FAILED',models:[{status:'failed',result:null}]});expect(JSON.stringify(await get())).not.toContain('PRIVATE_RAW');await db.galleryAsset.update({where:{id:'asset-a'},data:{contentHash:'changed'}});expect((await get()).stale).toBe(true);
 });
 it('shares admission with other visual tests without model switching',async()=>{const lock=await import('@/lib/visionTaskLock');expect(lock.reserveVisionTask('other')).toBe(true);try{expect((await call('POST','gallery','asset-a',payload())).status).toBe(409);}finally{lock.releaseVisionTask('other');}expect(mocks.complete).not.toHaveBeenCalled();});
 it('cascades private results when their source is deleted',async()=>{
  await call('POST','jobs','job-a',payload(),wa,'output-1');await settle();await db.job.delete({where:{id:'job-a'}});expect(await db.joyTagRun.count()).toBe(0);
 });
 it('runs two models sequentially and persists the first while the second is pending',async()=>{
  let release!:(v:unknown)=>void;
  mocks.complete.mockResolvedValueOnce(result).mockImplementationOnce(()=>new Promise(resolve=>{release=resolve;}));
  await call('POST','gallery','asset-a',{...payload(),models:['swinv2','eva02']});
  await vi.waitFor(()=>expect(mocks.complete).toHaveBeenCalledTimes(2));
  expect(mocks.complete.mock.calls.map(call=>call[2])).toEqual(['swinv2','eva02']);
  expect((await get()).models.map((m:any)=>m.status)).toEqual(['completed','running']);
  expect((await get()).models[0].result).toEqual(result);
  release(result);await settle();expect((await get()).models.map((m:any)=>m.status)).toEqual(['completed','completed']);
 });
 it('keeps completed results if the second model fails or is cancelled',async()=>{
  mocks.complete.mockResolvedValueOnce(result).mockRejectedValueOnce(Object.assign(new Error('private'),{code:'MODEL_UNAVAILABLE'}));
  await call('POST','gallery','asset-a',{...payload(),models:['swinv2','eva02']});await settle();
  expect(await get()).toMatchObject({status:'completed',models:[{status:'completed',result},{status:'failed',errorCode:'MODEL_UNAVAILABLE',result:null}]});
  let release!:(v:unknown)=>void;mocks.complete.mockReset().mockResolvedValueOnce(result).mockImplementationOnce(()=>new Promise(resolve=>{release=resolve;}));
  await call('POST','gallery','asset-a',{...payload(),models:['swinv2','eva02']});await vi.waitFor(()=>expect(mocks.complete).toHaveBeenCalledTimes(2));
  const row=await get();await call('DELETE','gallery','asset-a',{id:row.id});release(result);await settle();
  expect(await get()).toMatchObject({status:'cancelled',models:[{status:'completed',result},{status:'cancelled',result:null}]});
 });
 it('rejects duplicate, unknown and empty selections and conflicting model retries',async()=>{
  for(const models of [[],['swinv2','swinv2'],['cloud'],['eva02','swinv2','eva02']])expect((await call('POST','gallery','asset-a',{...payload(),models})).status).toBe(400);
  const body=payload();await call('POST','gallery','asset-a',body);await settle();expect((await call('POST','gallery','asset-a',{...body,models:['eva02']})).status).toBe(409);
 });
 it('keeps retired legacy JoyTag results stored but hidden',async()=>{
  await call('POST','gallery','asset-a',payload());await settle();const row=await get();await db.joyTagRun.update({where:{id:row.id},data:{resultJson:JSON.stringify(result)}});
  expect(await get()).toMatchObject({models:[]});
  expect((await db.joyTagRun.findUnique({where:{id:row.id}}))!.resultJson).toBe(JSON.stringify(result));
 });

 it('rejects retired JoyTag and keeps only EVA02 from historical mixed runs',async()=>{
  expect((await call('POST','gallery','asset-a',{...payload(),models:['joytag']})).status).toBe(400);
  await call('POST','gallery','asset-a',{...payload(),models:['eva02']});await settle();const row=await get();
  const old=JSON.stringify({version:2,models:[{modelKey:'joytag',status:'completed',result,errorCode:null,durationMs:100},row.models[0]]});
  await db.joyTagRun.update({where:{id:row.id},data:{resultJson:old}});
  expect(await get()).toMatchObject({models:[{modelKey:'eva02',result}]});
  expect((await db.joyTagRun.findUnique({where:{id:row.id}}))!.resultJson).toBe(old);
 });

});
