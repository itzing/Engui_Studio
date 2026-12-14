import { beforeAll, beforeEach, afterAll, it, expect, vi } from 'vitest';
import { mkdtempSync, readFileSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import type { PrismaClient } from '@prisma/client';
const ffmpeg=vi.hoisted(()=>({isFFmpegAvailable:vi.fn(async()=>true),extractVideoFrame:vi.fn()}));
vi.mock('@/lib/ffmpegService',()=>({ffmpegService:ffmpeg}));
let db:PrismaClient,dir:string,root:string,sourceUrl:string;
let queue:typeof import('@/lib/galleryDerivativeQueue'),derivatives:typeof import('@/lib/galleryDerivatives'),scope:typeof import('@/lib/workspaces/context');
const ws='synthetic-thumb-'+randomUUID(),other=ws+'-other';
const within=<T>(fn:()=>T,id=ws)=>scope.withWorkspaceMaintenance(id,fn);
const q=<T=any>(sql:string,...args:unknown[])=>db.$queryRawUnsafe<T[]>(sql,...args);
const ex=(sql:string,...args:unknown[])=>db.$executeRawUnsafe(sql,...args);
const asset=(id:string,data:Record<string,unknown>={})=>within(()=>db.galleryAsset.create({data:{id,workspaceId:ws,type:'image',originalUrl:sourceUrl,previewUrl:sourceUrl,derivativeStatus:'pending',contentHash:id,userTags:'["neutral_manual"]',autoTags:'["neutral_auto"]',...data}}));
beforeAll(async()=>{
 dir=mkdtempSync(path.join(tmpdir(),'engui-derivatives-test-'));const url='file:'+path.join(dir,'test.db');const schema=path.join(dir,'schema.prisma');writeFileSync(schema,readFileSync('prisma/schema.prisma','utf8').replace('file:./db/database.db',url));
 execFileSync(process.execPath,['node_modules/prisma/build/index.js','db','push','--schema',schema,'--skip-generate'],{stdio:'pipe'});
 for(const name of ['20261214_visual_tag_index.sql','20261214_gallery_derivative_queue.sql'])execFileSync('python3',['-c',"import sqlite3,sys; c=sqlite3.connect(sys.argv[1]); c.executescript(open(sys.argv[2]).read()); c.commit()",path.join(dir,'test.db'),'prisma/migrations/'+name],{stdio:'pipe'});
 process.env.ENGUI_DATABASE_URL=url;process.env.ENGUI_ISOLATED_VALIDATION='1';db=(await import('@/lib/prisma')).prisma;scope=await import('@/lib/workspaces/context');queue=await import('@/lib/galleryDerivativeQueue');derivatives=await import('@/lib/galleryDerivatives');
 for(const id of [ws,other])await db.workspace.create({data:{id,userId:'user-with-settings',name:id}});
 root=path.join(process.cwd(),'public/generations',ws);mkdirSync(root,{recursive:true});sourceUrl='/generations/'+ws+'/source.png';
 await sharp({create:{width:1024,height:768,channels:3,background:'#4060a0'}}).png().toFile(path.join(root,'source.png'));
},60000);
beforeEach(async()=>{
 for(const t of ['visual_tag_settings','gallery_assets','visual_tag_generations'])await ex('DELETE FROM '+t);
 ffmpeg.isFFmpegAvailable.mockReset().mockResolvedValue(true);ffmpeg.extractVideoFrame.mockReset().mockImplementation(async(_in:string,out:string)=>{await sharp({create:{width:64,height:48,channels:3,background:'#808080'}}).jpeg().toFile(out);});
});
afterAll(async()=>{await db?.$disconnect();await (globalThis as any).enguiAuditPrisma?.$disconnect();delete process.env.ENGUI_DATABASE_URL;delete process.env.ENGUI_ISOLATED_VALIDATION;for(const p of [dir,root,path.join(process.cwd(),'public/generations/gallery',ws),path.join(process.cwd(),'public/generations/gallery',other)])if(p)rmSync(p,{recursive:true,force:true});});
it('enqueues a plain insert without a UI/MCP scheduling call and creates small WebP files',async()=>{
 await asset('plain');expect(await q('SELECT status FROM gallery_derivative_jobs')).toEqual([{status:'queued'}]);await queue.runGalleryDerivativeTick();
 const a=(await q('SELECT originalUrl,thumbnailUrl,previewUrl,userTags,autoTags,derivativeStatus FROM gallery_assets'))[0];expect(a.originalUrl).toBe(sourceUrl);expect(a.userTags).toBe('["neutral_manual"]');expect(a.autoTags).toBe('["neutral_auto"]');expect(a.derivativeStatus).toBe('completed');
 const meta=await sharp(path.join(process.cwd(),'public',a.thumbnailUrl)).metadata();expect(meta).toMatchObject({width:480,height:480,format:'webp'});expect(a.thumbnailUrl).not.toBe(a.originalUrl);
 expect(await queue.runGalleryDerivativeTick()).toBe(false);expect((await q('SELECT attempts FROM gallery_derivative_jobs'))[0].attempts).toBe(1);
});
it('transaction rollback leaves neither an item nor a derivative job',async()=>{
 await expect(within(()=>db.$transaction(async tx=>{await tx.galleryAsset.create({data:{id:'rollback',workspaceId:ws,type:'image',originalUrl:sourceUrl,contentHash:'synthetic-rollback'}});throw Error('rollback');}))).rejects.toThrow(/^rollback$/);expect(await q('SELECT assetId FROM gallery_derivative_jobs')).toHaveLength(0);
});
it('does not enqueue already-complete imports, audio, or trashed new entries',async()=>{
 await asset('done',{derivativeStatus:'completed',thumbnailUrl:'/synthetic-thumb.webp'});await asset('audio',{type:'audio'});await asset('trash',{trashed:true});expect(await q('SELECT assetId FROM gallery_derivative_jobs')).toHaveLength(0);
});
it('deduplicates enqueue and recovers expired running leases without redoing completed items',async()=>{
 await asset('recover');await within(()=>queue.enqueueGalleryDerivative('recover'));await within(()=>queue.enqueueGalleryDerivative('recover'));
 await ex("UPDATE gallery_derivative_jobs SET status='running',attempts=1,leaseOwner='dead-process',leaseUntil=1");await queue.runGalleryDerivativeTick();expect(await q('SELECT status,attempts FROM gallery_derivative_jobs')).toEqual([{status:'completed',attempts:2}]);
});
it('fails missing files with bounded retries instead of publishing originals as thumbnails',async()=>{
 await asset('missing',{originalUrl:'/generations/'+ws+'/missing.png'});for(let n=0;n<3;n++){await queue.runGalleryDerivativeTick();await ex('UPDATE gallery_derivative_jobs SET nextAttempt=0');}
 expect(await q('SELECT status,attempts,errorCode FROM gallery_derivative_jobs')).toEqual([{status:'failed',attempts:3,errorCode:'SOURCE_UNAVAILABLE'}]);expect((await q('SELECT derivativeStatus,thumbnailUrl FROM gallery_assets'))[0]).toEqual({derivativeStatus:'failed',thumbnailUrl:null});expect(await queue.runGalleryDerivativeTick()).toBe(false);
 await ex('UPDATE gallery_assets SET originalUrl=? WHERE id=?',sourceUrl,'missing');await queue.runGalleryDerivativeTick();expect((await q('SELECT status FROM gallery_derivative_jobs'))[0].status).toBe('completed');
});
it('isolates explicit repair targets to the current workspace and cascades deleted items',async()=>{
 await asset('foreign',{workspaceId:other});await expect(within(()=>derivatives.generateGalleryDerivatives('foreign'))).rejects.toThrow('not found');expect(await queue.runGalleryDerivativeTick({assetId:'foreign',workspaceId:ws})).toBe(false);
 await ex('DELETE FROM gallery_assets WHERE id=?','foreign');expect(await q('SELECT assetId FROM gallery_derivative_jobs')).toHaveLength(0);
});
it('protects against stale completion after a source change and does not overlap GPU-independent jobs',async()=>{
 await asset('video',{type:'video'});
 ffmpeg.extractVideoFrame.mockImplementationOnce(async(_in:string,out:string)=>{
  expect(await queue.runGalleryDerivativeTick()).toBe(false);
  await ex("UPDATE gallery_assets SET contentHash='new-revision' WHERE id='video'");
  await sharp({create:{width:64,height:48,channels:3,background:'#808080'}}).jpeg().toFile(out);
 });
 await queue.runGalleryDerivativeTick();expect((await q('SELECT status,version FROM gallery_derivative_jobs'))[0]).toEqual({status:'queued',version:1});expect((await q('SELECT thumbnailUrl FROM gallery_assets'))[0].thumbnailUrl).toBeNull();
 await queue.runGalleryDerivativeTick();expect((await q('SELECT status FROM gallery_derivative_jobs'))[0].status).toBe('completed');
});
it('skips deleting workspaces and cancelled trashed assets, then restores pending work',async()=>{
 await asset('skip');await ex("UPDATE workspaces SET lifecycle='deleting' WHERE id=?",ws);expect(await queue.runGalleryDerivativeTick()).toBe(false);await ex("UPDATE workspaces SET lifecycle='active' WHERE id=?",ws);
 await ex("UPDATE gallery_assets SET trashed=1 WHERE id='skip'");expect(await queue.runGalleryDerivativeTick()).toBe(false);await ex("UPDATE gallery_assets SET trashed=0 WHERE id='skip'");await queue.runGalleryDerivativeTick();expect((await q('SELECT status FROM gallery_derivative_jobs'))[0].status).toBe('completed');
});
it('retains existing image visual tags on thumbnail repair but invalidates changed video covers',async()=>{
 await ex("INSERT INTO visual_tag_generations(id,workspaceId,modelRevision,threshold,status,createdAt) VALUES('gen',?,'synthetic',0.5,'active',0)",ws);await ex("INSERT INTO visual_tag_settings(workspaceId,activeId) VALUES(?,'gen')",ws);
 await asset('image');await asset('cover',{type:'video'});await ex("UPDATE visual_tag_items SET status='completed',version=0");await ex("INSERT OR IGNORE INTO visual_tag_terms(id,name,normalized,category) VALUES(1,'neutral_shape','neutral_shape','general')");
 for(const id of ['image','cover'])await ex("INSERT INTO visual_asset_tags VALUES(?,'gen',?,1,0.9)",ws,id);
 await queue.runGalleryDerivativeTick({assetId:'image',workspaceId:ws});expect((await q("SELECT status,version FROM visual_tag_items WHERE assetId='image'"))[0]).toEqual({status:'completed',version:0});expect(await q("SELECT tagId FROM visual_asset_tags WHERE assetId='image'")).toHaveLength(1);
 await queue.runGalleryDerivativeTick({assetId:'cover',workspaceId:ws});expect((await q("SELECT status FROM visual_tag_items WHERE assetId='cover'"))[0].status).toBe('queued');expect(await q("SELECT tagId FROM visual_asset_tags WHERE assetId='cover'")).toHaveLength(0);
});
it('keeps targeted synchronous backfill compatible and does not fall back when ffmpeg is unavailable',async()=>{
 await asset('direct');const result=await within(()=>derivatives.backfillGalleryDerivatives(ws,1,['direct']));expect(result.results[0].derivativeStatus).toBe('completed');
 await asset('video',{type:'video'});ffmpeg.isFFmpegAvailable.mockResolvedValue(false);await queue.runGalleryDerivativeTick();expect((await q("SELECT errorCode FROM gallery_derivative_jobs WHERE assetId='video'"))[0].errorCode).toBe('FFMPEG_UNAVAILABLE');
});

it('marks a repeatedly interrupted job failed instead of leaving processing forever',async()=>{
 await asset('interrupted');await ex("UPDATE gallery_assets SET derivativeStatus='processing'");await ex("UPDATE gallery_derivative_jobs SET status='running',attempts=3,leaseOwner='dead',leaseUntil=1");
 expect(await queue.runGalleryDerivativeTick()).toBe(false);expect((await q('SELECT derivativeStatus FROM gallery_assets'))[0].derivativeStatus).toBe('failed');
});
