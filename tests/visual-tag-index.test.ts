import { beforeAll,beforeEach,afterAll,it,expect,vi } from 'vitest';
import { mkdtempSync,readFileSync,writeFileSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import sharp from 'sharp';
import type { PrismaClient } from '@prisma/client';
const mock=vi.hoisted(()=>({run:vi.fn(),stop:vi.fn(),image:vi.fn(),instances:0}));
vi.mock('@/lib/visualInput/media',()=>({prepareVisualInput:mock.image}));
vi.mock('@/lib/visualTags/resident',()=>({ResidentTagger:class {constructor(){mock.instances++;}run=mock.run;stop=mock.stop;}}));
let db:PrismaClient,dir:string;
let srv:typeof import('@/lib/visualTags/server'),worker:typeof import('@/lib/visualTags/worker'),search:typeof import('@/lib/visualTags/search'),feed:typeof import('@/lib/visualTags/feed'),scope:typeof import('@/lib/workspaces/context');
const ws='synthetic-index-a',other='synthetic-index-b';
const within=<T>(fn:()=>T,id=ws)=>scope.withWorkspaceMaintenance(id,fn);
const q=<T=any>(sql:string,...args:unknown[])=>db.$queryRawUnsafe<T[]>(sql,...args);
const ex=(sql:string,...args:unknown[])=>db.$executeRawUnsafe(sql,...args);
const vector=()=>Array.from({length:10861},(_,i)=>i===1?0.9:i===2?0.5296:0.1);
const asset=(id:string,data:Record<string,unknown>={})=>within(()=>db.galleryAsset.create({data:{id,workspaceId:ws,type:'image',originalUrl:'/uploads/synthetic.png',contentHash:id,userTags:'["legacy_manual"]',autoTags:'["legacy_auto"]',...data}}));
const start=()=>within(()=>srv.startGeneration());
const state=()=> (globalThis as any).visualIndexWorker;
async function indexed(count=1){for(let i=0;i<count;i++)await asset('a'+i);const id=await start();for(let i=0;i<count;i++)await worker.runIndexTick();await worker.publishReadyGenerations();return id;}
beforeAll(async()=>{
 dir=mkdtempSync(path.join(tmpdir(),'engui-visual-index-test-'));const url='file:'+path.join(dir,'test.db');const schema=path.join(dir,'schema.prisma');writeFileSync(schema,readFileSync('prisma/schema.prisma','utf8').replace('file:./db/database.db',url));
 execFileSync(process.execPath,['node_modules/prisma/build/index.js','db','push','--schema',schema,'--skip-generate'],{stdio:'pipe'});
 execFileSync('python3',['-c',"import sqlite3,sys; c=sqlite3.connect(sys.argv[1]); c.executescript(open(sys.argv[2]).read()); c.commit()",path.join(dir,'test.db'),'prisma/migrations/20261214_visual_tag_index.sql'],{stdio:'pipe'});
 process.env.ENGUI_DATABASE_URL=url;process.env.ENGUI_ISOLATED_VALIDATION='1';db=(await import('@/lib/prisma')).prisma;scope=await import('@/lib/workspaces/context');srv=await import('@/lib/visualTags/server');worker=await import('@/lib/visualTags/worker');search=await import('@/lib/visualTags/search');feed=await import('@/lib/visualTags/feed');
 for(const id of [ws,other])await db.workspace.create({data:{id,userId:'user-with-settings',name:id}});
 for(let offset=0;offset<10861;offset+=150){const n=Math.min(150,10861-offset);await ex('INSERT INTO visual_tag_terms(id,name,normalized,category) VALUES '+Array.from({length:n},()=>'(?,?,?,?)').join(','),...Array.from({length:n},(_,i)=>[offset+i,'label_'+(offset+i),'label_'+(offset+i),'general']).flat());}
},60000);
beforeEach(async()=>{
 worker.stopVisualIndexModel();for(const t of ['visual_tag_settings','gallery_assets','visual_tag_generations','gallery_tag_feeds'])await ex('DELETE FROM '+t);
 (globalThis as any).visualFeedManifests?.clear();mock.instances=0;mock.run.mockReset().mockResolvedValue({values:vector(),inferenceMs:1,device:'cuda'});mock.stop.mockClear();mock.image.mockReset().mockResolvedValue('data:image/png;base64,'+(await sharp({create:{width:64,height:48,channels:3,background:'#808080'}}).png().toBuffer()).toString('base64'));
});
afterAll(async()=>{worker?.stopVisualIndexModel();await db?.$disconnect();await (globalThis as any).enguiAuditPrisma?.$disconnect();delete process.env.ENGUI_DATABASE_URL;delete process.env.ENGUI_ISOLATED_VALIDATION;if(dir)rmSync(dir,{recursive:true,force:true});});
it('builds a shadow generation, keeps old tags until atomic activation, then exact searches',async()=>{
 await asset('a');await asset('v',{type:'video',thumbnailUrl:'/uploads/cover.png'});const id=await start();expect(await start()).toBe(id);
 await worker.runIndexTick();expect((await q('SELECT userTags FROM gallery_assets WHERE id=?','a'))[0].userTags).toContain('legacy_manual');
 expect((await within(()=>srv.getIndexStatus())).config?.activeId).toBeNull();await worker.runIndexTick();await worker.publishReadyGenerations();
 expect(mock.instances).toBe(1);expect(mock.image.mock.calls.map(c=>c.slice(0,2))).toContainEqual(['/uploads/cover.png',false]);
 expect((await within(()=>srv.getIndexStatus())).config?.activeId).toBe(id);expect((await q('SELECT userTags,autoTags FROM gallery_assets')).every(a=>a.userTags==='[]'&&a.autoTags==='[]')).toBe(true);
 expect((await within(()=>search.galleryPage(new URLSearchParams('q=label_1+label_2')))).pagination.totalCount).toBe(2);
 expect((await within(()=>search.galleryPage(new URLSearchParams('q=label')))).pagination.totalCount).toBe(0);
 expect((await within(()=>search.galleryPage(new URLSearchParams('q=any:label_1,label_999+-label_3')))).pagination.totalCount).toBe(2);
 expect((await within(()=>search.galleryPage(new URLSearchParams('q=-label_1')))).pagination.totalCount).toBe(0);
});
it('enqueues new items automatically and excludes unprocessed items even from negative filters',async()=>{
 await indexed();await asset('new');let page=await within(()=>search.galleryPage(new URLSearchParams('q=-label_99')));expect(page.pagination.totalCount).toBe(1);
 expect((await q('SELECT userTags,autoTags FROM gallery_assets WHERE id=?','new'))[0]).toEqual({userTags:'[]',autoTags:'[]'});
 await worker.runIndexTick();page=await within(()=>search.galleryPage(new URLSearchParams('q=-label_99')));expect(page.pagination.totalCount).toBe(2);
 await ex("UPDATE gallery_assets SET autoTags='[\"old_again\"]' WHERE id='new'");expect((await q('SELECT autoTags FROM gallery_assets WHERE id=?','new'))[0].autoTags).toBe('[]');
});
it('invalidates results on source/cover change and rejects late lease completions',async()=>{
 const gen=await indexed();await ex("UPDATE gallery_assets SET contentHash='updated' WHERE id='a0'");expect((await q('SELECT status,version FROM visual_tag_items'))[0]).toMatchObject({status:'queued',version:1});expect(await q('SELECT * FROM visual_asset_tags')).toHaveLength(0);
 await ex("UPDATE visual_tag_items SET status='running',leaseOwner=?",state().owner);await worker.commitResult({workspaceId:ws,generationId:gen,assetId:'a0',version:0,attempts:0,threshold:0.5296},vector(),'old',1,10,10);expect((await q('SELECT status FROM visual_tag_items'))[0].status).toBe('running');
});
it('pause/resume preserves results and invalidates running leases immediately',async()=>{
 await asset('a');const gen=await start();await ex("UPDATE visual_tag_items SET status='running',leaseOwner=?,leaseUntil=?",state().owner,Date.now()+10000);await within(()=>srv.controlIndex('pause'));
 await worker.commitResult({workspaceId:ws,generationId:gen,assetId:'a',version:0,attempts:0,threshold:0.5296},vector(),'old',1,1,1);
 expect((await q('SELECT status,version FROM visual_tag_items'))[0]).toMatchObject({status:'queued',version:1});await within(()=>srv.controlIndex('resume'));await worker.runIndexTick();await worker.publishReadyGenerations();expect((await within(()=>srv.getIndexStatus())).config?.activeId).toBe(gen);
});
it('cancelled builds cannot activate and rollback restores archived tags without deleting media',async()=>{
 await indexed();const gen=await start();await within(()=>srv.controlIndex('cancel'));await worker.publishReadyGenerations();expect((await q('SELECT status FROM visual_tag_generations WHERE id=?',gen))[0].status).toBe('cancelled');
 await within(()=>srv.controlIndex('rollback'));expect((await q('SELECT userTags FROM gallery_assets'))[0].userTags).toBe('["legacy_manual"]');expect((await within(()=>srv.getIndexStatus())).config?.enabled).toBeFalsy();expect(await db.galleryAsset.count()).toBe(1);
});
it('recovers expired leases after restart without rerunning completed rows',async()=>{
 await asset('a');await asset('b');await start();await worker.runIndexTick();await ex("UPDATE visual_tag_items SET status='running',leaseOwner='dead-instance',leaseUntil=1 WHERE assetId='b'");worker.stopVisualIndexModel();await worker.runIndexTick();expect(mock.run).toHaveBeenCalledTimes(2);expect((await q('SELECT status FROM visual_tag_items')).every(i=>i.status==='completed')).toBe(true);
});
it('missing covers retry, fail without partial activation, and requeue when the cover arrives',async()=>{
 await asset('v',{type:'video',thumbnailUrl:null});await start();for(let i=0;i<3;i++){await worker.runIndexTick();await ex('UPDATE visual_tag_items SET nextAttempt=0');}
 expect((await q('SELECT status,errorCode FROM visual_tag_items'))[0]).toMatchObject({status:'failed',errorCode:'COVER_NOT_READY'});expect(mock.run).not.toHaveBeenCalled();await worker.publishReadyGenerations();expect((await within(()=>srv.getIndexStatus())).config?.activeId).toBeNull();
 await ex("UPDATE gallery_assets SET thumbnailUrl='/uploads/cover.png' WHERE id='v'");await worker.runIndexTick();await worker.publishReadyGenerations();expect((await within(()=>srv.getIndexStatus())).config?.activeId).toBeTruthy();
});
it('is workspace scoped for search, feeds, updates and generation activation',async()=>{
 await indexed();await asset('foreign',{workspaceId:other});expect((await q('SELECT * FROM visual_tag_items WHERE workspaceId=?',other))).toHaveLength(0);
 expect((await within(()=>search.galleryPage(new URLSearchParams('q=label_1')),other)).assets).toHaveLength(0);
 const id=await within(()=>srv.saveFeed({name:'Shapes',query:'label_1 -label_9',options:{bucket:'all',type:'image'}}));expect(await within(()=>srv.listFeeds(),other)).toHaveLength(0);
 await expect(within(()=>srv.saveFeed({id,name:'cross-scope',query:''}),other)).rejects.toThrow('FEED_NOT_FOUND');
 await expect(within(()=>search.searchSpec(new URLSearchParams('feedId='+id)),other)).rejects.toThrow('FEED_NOT_FOUND');
 const loaded=await within(()=>search.galleryPage(new URLSearchParams('feedId='+id)));expect(loaded.assets).toHaveLength(1);
});
it('handles an empty successful result distinctly from pending, and retains compressed complete scores',async()=>{
 mock.run.mockResolvedValue({values:Array(10861).fill(0),inferenceMs:1,device:'cuda'});await indexed();expect(await q('SELECT * FROM visual_asset_tags')).toHaveLength(0);expect((await q('SELECT length(scores) AS n FROM visual_tag_items'))[0].n).toBeGreaterThan(0);
 expect((await within(()=>search.galleryPage(new URLSearchParams('q=-label_1')))).assets).toHaveLength(1);
});
it('rejects malformed vectors atomically and pauses unavailable GPU without CPU fallback',async()=>{
 await asset('a');await start();mock.run.mockRejectedValueOnce(new Error('MODEL_UNAVAILABLE'));await worker.runIndexTick();expect((await q('SELECT status,errorCode FROM visual_tag_generations'))[0]).toMatchObject({status:'paused',errorCode:'MODEL_UNAVAILABLE'});
 await within(()=>srv.controlIndex('retry'));await ex('UPDATE visual_tag_items SET nextAttempt=0');mock.run.mockResolvedValueOnce({values:[1],inferenceMs:1,device:'cuda'});await worker.runIndexTick();expect(await q('SELECT * FROM visual_asset_tags')).toHaveLength(0);expect((await q('SELECT errorCode FROM visual_tag_items'))[0].errorCode).toBe('INVALID_OUTPUT');
});
it('paginates bounded Flow windows without repeating candidates and rechecks Trash',async()=>{
 await indexed(70);const first=await within(()=>feed.feedWindow(new URLSearchParams('mode=flow&includeImages=true&includeVideos=false&q=label_1&seed=stable')));
 const flat=(x:any)=>[...x.previous,...(x.current?[x.current]:[]),...x.next];expect(flat(first)).toHaveLength(64);expect(first.pagination.hasAfter).toBe(true);
 const second=await within(()=>feed.feedWindow(new URLSearchParams('mode=flow&includeImages=true&includeVideos=false&q=label_1&seed=stable&direction=after&cursor='+first.pagination.afterCursor)));expect(flat(second)).toHaveLength(6);expect(new Set([...flat(first),...flat(second)].map(a=>a.id)).size).toBe(70);
 await ex('UPDATE gallery_assets SET trashed=1 WHERE id=?',flat(first)[0].id);const again=await within(()=>feed.feedWindow(new URLSearchParams('mode=flow&includeImages=true&includeVideos=false&q=label_1&seed=stable')));expect(flat(again).some(a=>a.id===flat(first)[0].id)).toBe(false);
},30000);

it('bypasses legacy prompt tagging for enrolled image/video assets without leaving enrichment pending',async()=>{
 await asset('a',{generationSnapshot:JSON.stringify({prompt:'synthetic forbidden_word',model:'synthetic_model'}),enrichmentStatus:'pending'});await start();
 const result=await within(async()=>(await import('@/lib/galleryEnrichment')).enrichGalleryAsset('a'));
 expect(result.autoTags).toEqual([]);expect(result.asset.enrichmentStatus).toBe('completed');expect(result.asset.autoTags).toBe('["legacy_auto"]');
});

it('requires every space-separated search tag rather than matching either one',async()=>{
 await indexed(3);
 // Replace only synthetic fixture associations, retaining completed index status.
 await ex('DELETE FROM visual_asset_tags WHERE (assetId=? AND tagId=?) OR (assetId=? AND tagId=?)','a0',2,'a1',1);
 const both=await within(()=>search.galleryPage(new URLSearchParams('q=label_1+label_2')));
 expect(both.pagination.totalCount).toBe(1);expect(both.assets.map(a=>a.id)).toEqual(['a2']);
 const either=await within(()=>search.galleryPage(new URLSearchParams('q=any:label_1,label_2')));
 expect(either.pagination.totalCount).toBe(3);
});
