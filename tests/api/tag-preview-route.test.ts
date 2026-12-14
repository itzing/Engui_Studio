import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { TAG_MODELS } from '@/lib/tagPreview/models';
import type { PrismaClient } from '@prisma/client';
const mocks = vi.hoisted(() => ({ config: vi.fn(), prepare: vi.fn(), load: vi.fn(), recognize: vi.fn(), image: vi.fn() }));
vi.mock('@/lib/tagPreview/provider', () => ({ visionConfig: mocks.config, prepareVision: mocks.prepare, loadVisionModel: mocks.load, recognizeTagTest: mocks.recognize }));
vi.mock('@/lib/tagPreview/media', () => ({ previewImage: mocks.image }));
let db: PrismaClient, dir: string;
let routes: typeof import('@/app/api/mobile/tag-previews/[assetId]/route');
const previousUrl = process.env.ENGUI_DATABASE_URL;
const wa = 'test-preview-a', wb = 'test-preview-b';
const runtime = () => (globalThis as any).enguiTagPreviewRuntime;
async function settle() { await runtime()?.task; }
const call = (method: 'GET' | 'POST' | 'DELETE', assetId = 'asset-a', body?: unknown, workspace: string | null = wa) => routes[method](new Request('http://localhost/api/mobile/tag-previews/' + assetId, {
 method, headers: { ...(workspace ? { 'x-workspace-id': workspace } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}),
}), { params: Promise.resolve({ assetId }) });
const start = (assetId = 'asset-a', key = randomUUID(), workspace = wa) => call('POST', assetId, { requestKey: key }, workspace);
const get = async (id = 'asset-a') => (await (await call('GET', id)).json()).preview;
beforeAll(async () => {
 dir = mkdtempSync(path.join(tmpdir(), 'engui-preview-test-')); const url = `file:${path.join(dir, 'test.db')}`;
 const schemaPath = path.join(dir, 'schema.prisma'); writeFileSync(schemaPath, readFileSync('prisma/schema.prisma', 'utf8').replace('file:./db/database.db', url));
 execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'db', 'push', '--schema', schemaPath, '--skip-generate'], { stdio: 'pipe' });
 process.env.ENGUI_DATABASE_URL = url; db = (await import('@/lib/prisma')).prisma;
 routes = await import('@/app/api/mobile/tag-previews/[assetId]/route');
 for (const id of [wa, wb]) await db.workspace.create({ data: { id, userId: 'user-with-settings', name: id } });
}, 60000);
beforeEach(async () => {
 await settle(); await db.tagModelPreview.deleteMany({}); await db.galleryAsset.deleteMany({}); await db.tagDefinition.deleteMany({});
 for (const [id, workspaceId, type] of [['asset-a', wa, 'image'], ['asset-b', wb, 'image'], ['video-a', wa, 'video']]) await db.galleryAsset.create({ data: {
   id, workspaceId, type, contentHash: id, originalUrl: type === 'video' ? '/uploads/video.mp4' : '/uploads/circle.png', thumbnailUrl: '/uploads/cover.png',
   generationSnapshot: JSON.stringify({ prompt: 'A blue circle', videoPrompt: type === 'video' ? 'Circle rotates' : undefined, sourceImageGenerationSnapshot: { prompt: 'Source blue circle' } }),
   userTags: '["manual-shape"]', autoTags: '["legacy"]' } });
 for (const [id, source, enabled] of [['blue', 'visual', true], ['round', 'both', true], ['motion', 'prompt', true], ['disabled', 'visual', false]] as const) await db.tagDefinition.create({ data: { id, workspaceId: wa, name: id, normalizedName: id, source, enabled } });
 mocks.config.mockReset().mockImplementation(async id => ({ baseUrl: 'http://127.0.0.1:8013', model: 'synthetic-vision', apiKey: '', provider: id === 'qwen3-vl-32b-runpod' ? 'runpod' : 'local' }));
 mocks.prepare.mockReset().mockResolvedValue(undefined); mocks.load.mockReset().mockResolvedValue(undefined); mocks.image.mockReset().mockResolvedValue('data:image/png;base64,synthetic');
 mocks.recognize.mockReset().mockImplementation(async (_config, tags, evidence) => ({visual:new Map(tags.filter((t:any)=>t.source!=='prompt'&&evidence.image).map((t:any)=>[t.id,'yes'])),prompt:new Map(tags.filter((t:any)=>t.source!=='visual'&&evidence.prompt).map((t:any)=>[t.id,'yes']))}));
});
afterAll(async () => { await settle(); await db?.$disconnect(); await (globalThis as any).enguiAuditPrisma?.$disconnect(); if (previousUrl === undefined) delete process.env.ENGUI_DATABASE_URL; else process.env.ENGUI_DATABASE_URL = previousUrl; if (dir) rmSync(dir, { recursive: true, force: true }); });
describe('manual mobile tag preview with synthetic data', () => {
 it('persists preview separately and never changes asset tags or includes disabled vocabulary', async () => {
   const before = await db.galleryAsset.findUnique({ where: { id: 'asset-a' } });
   const response = await start(); expect(response.status).toBe(202); expect(response.headers.get('cache-control')).toBe('private, no-store');
   await settle(); const preview = await get(); expect(preview.status).toBe('completed'); expect(preview.result.tags.map((t: any) => t.id)).toEqual(['blue','motion','round']);
   expect(preview.result.tags[0]).toMatchObject({ visual: 'yes', prompt: 'not_checked' });
   expect(preview.result.tags[1]).toMatchObject({ visual: 'not_checked', prompt: 'yes' });
   expect(await db.galleryAsset.findUnique({ where: { id: 'asset-a' } })).toEqual(before);
   expect(mocks.image).toHaveBeenCalledWith('/uploads/circle.png');
   expect(await db.tagModelPreview.count()).toBe(1);
 });
 it('uses only video cover; evaluates saved video and source image prompts separately from vision', async () => {
   await start('video-a'); await settle(); expect(mocks.image).toHaveBeenCalledWith('/uploads/cover.png');
   expect(mocks.recognize).toHaveBeenCalledTimes(1);
   expect(mocks.recognize.mock.calls[0][2]).toEqual({ image: 'data:image/png;base64,synthetic', prompt: 'Circle rotates\n\nSource blue circle' });
   expect((await get('video-a')).result.mediaKind).toBe('video');
 });
 it('requires active workspace and hides foreign assets and previews', async () => {
   expect((await call('GET', 'asset-a', undefined, null)).status).toBe(400);
   expect((await start('asset-b')).status).toBe(404);
   await start(); await settle(); expect((await call('GET','asset-a',undefined,wb)).status).toBe(404);
   const id=(await get()).id; expect((await call('DELETE','asset-a',{id},wb)).status).toBe(404);
   expect(mocks.recognize).toHaveBeenCalledTimes(1);
 });
 it('rejects empty dictionary, trashed assets and malformed request without starting', async () => {
   expect((await call('POST','asset-a',{requestKey:'invalid'})).status).toBe(400);
   await db.tagDefinition.updateMany({data:{enabled:false}});
   expect((await (await start()).json()).code).toBe('EMPTY_DICTIONARY');
   await db.galleryAsset.update({where:{id:'asset-a'},data:{trashed:true}});
   expect((await start()).status).toBe(404); expect(mocks.prepare).not.toHaveBeenCalled();
 });
 it('marks prompt evidence not checked when no prompt was saved', async () => {
   await db.galleryAsset.update({where:{id:'asset-a'},data:{generationSnapshot:null}});
   await start(); await settle(); const p=await get();expect(p.result.promptAvailable).toBe(false);expect(mocks.recognize).toHaveBeenCalledTimes(1);
   expect(p.result.tags.every((t:any)=>t.prompt==='not_checked')).toBe(true);
 });
 it('does not open any media for a prompt-only dictionary',async()=>{
   await db.tagDefinition.updateMany({data:{source:'prompt'}}); await start('video-a');await settle();expect(mocks.image).not.toHaveBeenCalled();expect(mocks.recognize).toHaveBeenCalledTimes(1);
 });
 it('deduplicates retries, retains one preview, and detects dictionary/source changes',async()=>{
   const key=randomUUID();await start('asset-a',key);await settle();const first=await get();
   await start('asset-a',key);await settle();expect(mocks.recognize).toHaveBeenCalledTimes(1);expect((await get()).id).toBe(first.id);
   await db.tagDefinition.update({where:{id:'blue'},data:{revision:2}});expect((await get()).stale).toBe(true);
   await start();await settle();expect((await get()).stale).toBe(false);expect(await db.tagModelPreview.count()).toBe(1);
   await db.galleryAsset.update({where:{id:'asset-a'},data:{generationSnapshot:'{}'}});expect((await get()).stale).toBe(true);
 });
 it.each([4001,8000])('passes the complete %i-character prompt without truncation',async length=>{
   const prompt='A blue circle. '.repeat(600).slice(0,length);
   await db.galleryAsset.update({where:{id:'asset-a'},data:{generationSnapshot:JSON.stringify({prompt})}});
   expect((await start()).status).toBe(202);await settle();
   expect(mocks.recognize.mock.calls[0][2]).toMatchObject({prompt});
   expect((await get()).status).toBe('completed');
 });
 it('bounds long inputs before model calls',async()=>{
   await db.galleryAsset.update({where:{id:'asset-a'},data:{generationSnapshot:JSON.stringify({prompt:'x'.repeat(8001)})}});
   expect((await (await start()).json()).code).toBe('INPUT_TOO_LARGE');expect(mocks.prepare).not.toHaveBeenCalled();
   expect(await db.tagModelPreview.count()).toBe(0);
 });
 it('applies the 8000-character limit to combined video and source prompts including the separator',async()=>{
   const videoPrompt='A blue circle. '.repeat(300).slice(0,4000);
   const sourcePrompt='A green square. '.repeat(300).slice(0,3998);
   await db.galleryAsset.update({where:{id:'video-a'},data:{generationSnapshot:JSON.stringify({videoPrompt,sourceImageGenerationSnapshot:{prompt:sourcePrompt}})}});
   expect((await start('video-a')).status).toBe(202);await settle();
   expect(mocks.recognize.mock.calls[0][2]).toMatchObject({prompt:videoPrompt+'\n\n'+sourcePrompt});
   await db.galleryAsset.update({where:{id:'video-a'},data:{generationSnapshot:JSON.stringify({videoPrompt,sourceImageGenerationSnapshot:{prompt:sourcePrompt+'x'}})}});
   mocks.prepare.mockClear();
   expect((await (await start('video-a')).json()).code).toBe('INPUT_TOO_LARGE');expect(mocks.prepare).not.toHaveBeenCalled();
 });
 it('does not impose a saved-prompt limit on visual-only tests',async()=>{
   await db.tagDefinition.updateMany({data:{source:'visual'}});
   await db.galleryAsset.update({where:{id:'asset-a'},data:{generationSnapshot:JSON.stringify({prompt:'x'.repeat(8001)})}});
   expect((await start()).status).toBe(202);await settle();
   expect(mocks.recognize).toHaveBeenCalledTimes(1);expect(mocks.recognize.mock.calls[0][2]).toEqual({image:'data:image/png;base64,synthetic'});
 });
 it('cancels without late result overwrite and serializes manual tests',async()=>{
   let release!:()=>void; const blocked=new Promise<void>(resolve=>{release=resolve;});mocks.prepare.mockReturnValue(blocked);
   await start(); const p=await get();
   expect((await (await start('video-a')).json()).code).toBe('BUSY');
   expect((await (await start()).json()).code).toBe('BUSY');
   expect((await call('DELETE','asset-a',{id:p.id})).status).toBe(200);release();await settle();
   expect((await get()).status).toBe('cancelled');expect(mocks.recognize).not.toHaveBeenCalled();
 });
 it('surfaces interrupted tests for explicit retry after restart',async()=>{
   await start();await settle();await db.tagModelPreview.updateMany({data:{status:'running',instanceId:'previous-process',resultJson:null}});
   expect((await get()).errorCode).toBe('INTERRUPTED');await start();await settle();expect((await get()).status).toBe('completed');
 });
 it('sanitizes exceptions without logs or partial results',async()=>{
   const log=vi.spyOn(console,'error').mockImplementation(()=>{});mocks.recognize.mockRejectedValue(new Error('PRIVATE_SYNTHETIC_OUTPUT'));
   try {await start();await settle();const p=await get();expect(p.status).toBe('failed');expect(p.errorCode).toBe('UNAVAILABLE');expect(p.result).toBe(null);expect(JSON.stringify(p)).not.toContain('PRIVATE_SYNTHETIC_OUTPUT');expect(log).not.toHaveBeenCalled();}finally{log.mockRestore();}
 });
 it('cascades deleted assets without touching other workspaces',async()=>{
   await start();await settle();await db.galleryAsset.delete({where:{id:'asset-a'}});expect(await db.tagModelPreview.count()).toBe(0);expect(await db.galleryAsset.count()).toBe(2);
 });
 it('runs both allowed models sequentially and preserves separate results without writing gallery tags',async()=>{
   const ids=['qwen3-vl-8b-caption','qwen3-vl-32b-runpod'];
   let active=0,peak=0; mocks.recognize.mockImplementation(async (_config,tags)=>{active++;peak=Math.max(peak,active);await new Promise(r=>setTimeout(r,2));active--;return {visual:new Map(tags.map((t:{id:string})=>[t.id,'yes'])),prompt:new Map(tags.map((t:{id:string})=>[t.id,'yes']))};});
   const before=await db.galleryAsset.findUnique({where:{id:'asset-a'}});
   const key=randomUUID();const response=await call('POST','asset-a',{requestKey:key,modelIds:ids});expect(response.status).toBe(202);
   const started=await response.json();expect(started.previews).toHaveLength(2);expect(new Set(started.previews.map((p:any)=>p.comparisonId)).size).toBe(1);
   await settle();const data=await (await call('GET')).json();expect(data.previews.every((p:any)=>p.status==='completed')).toBe(true);
   expect(new Set(data.previews.map((p:any)=>p.inputFingerprint)).size).toBe(1);expect(peak).toBe(1);expect(mocks.recognize).toHaveBeenCalledTimes(2);expect(mocks.load).toHaveBeenCalledTimes(1);
   expect(await db.galleryAsset.findUnique({where:{id:'asset-a'}})).toEqual(before);
   await call('POST','asset-a',{requestKey:key,modelIds:ids});await settle();expect(mocks.load).toHaveBeenCalledTimes(1);
   const other=data.previews.find((p:any)=>p.modelKey==='qwen3-vl-32b-runpod');
   await start();await settle();const next=await (await call('GET')).json();expect(next.previews).toHaveLength(2);expect(next.previews.find((p:any)=>p.modelKey==='qwen3-vl-32b-runpod')).toEqual(other);
 });
 it('runs cloud comparisons without starting or switching the local GPU service',async()=>{
   mocks.config.mockResolvedValue({provider:'runpod',baseUrl:'',model:'synthetic-cloud',apiKey:''});
   const before=await db.galleryAsset.findUnique({where:{id:'asset-a'}});
   expect((await call('POST','asset-a',{requestKey:randomUUID(),modelIds:['qwen3-vl-32b-runpod']})).status).toBe(202);await settle();
   expect(mocks.prepare).not.toHaveBeenCalled();expect(mocks.load).not.toHaveBeenCalled();expect(mocks.recognize).toHaveBeenCalledTimes(1);
   expect(mocks.recognize.mock.calls[0][0].context.requestKey).toBeTruthy();
   expect(await db.galleryAsset.findUnique({where:{id:'asset-a'}})).toEqual(before);
   expect((await (await call('GET')).json()).previews[0].status).toBe('completed');
 });
 it('rejects retired, unknown, duplicate and changed retry model selections',async()=>{
   for (const modelIds of [['unknown'],['qwen35-2b-heretic'],['gemma4-e2b-qat'],['qwen35-4b-heretic'],['joycaption-beta-one-8b'],['qwen3-vl-32b-runpod','qwen3-vl-32b-runpod'],[]]) expect((await call('POST','asset-a',{requestKey:randomUUID(),modelIds})).status).toBe(400);
   expect(mocks.prepare).not.toHaveBeenCalled();expect(await db.tagModelPreview.count()).toBe(0);
   const key=randomUUID();await start('asset-a',key);await settle();
   expect((await call('POST','asset-a',{requestKey:key,modelIds:['qwen3-vl-32b-runpod']})).status).toBe(400);
 });
 it('continues the comparison after one model fails and retains completed models',async()=>{
   mocks.load.mockRejectedValueOnce(new Error('PRIVATE_SYNTHETIC_LOAD'));
   await call('POST','asset-a',{requestKey:randomUUID(),modelIds:['qwen3-vl-8b-caption','qwen3-vl-32b-runpod']});await settle();
   const data=await (await call('GET')).json();expect(data.previews.find((p:any)=>p.modelKey==='qwen3-vl-8b-caption').status).toBe('failed');
   expect(data.previews.find((p:any)=>p.modelKey==='qwen3-vl-32b-runpod').status).toBe('completed');expect(JSON.stringify(data)).not.toContain('PRIVATE_SYNTHETIC_LOAD');
 });
 it('cancels the whole pending comparison and never starts queued models',async()=>{
   let release!:()=>void;mocks.prepare.mockReturnValueOnce(new Promise<void>(r=>{release=r;}));
   const response=await call('POST','asset-a',{requestKey:randomUUID(),modelIds:['qwen3-vl-8b-caption','qwen3-vl-32b-runpod']});
   const data=await response.json();expect((await call('DELETE','asset-a',{id:data.previews[0].id})).status).toBe(200);
   release();await settle();const next=await (await call('GET')).json();expect(next.previews.every((p:any)=>p.status==='cancelled')).toBe(true);expect(mocks.recognize).not.toHaveBeenCalled();
 });
 it('marks previous model results stale after dictionary changes while a rerun is current',async()=>{
   await call('POST','asset-a',{requestKey:randomUUID(),modelIds:['qwen3-vl-8b-caption','qwen3-vl-32b-runpod']});await settle();
   await db.tagDefinition.update({where:{id:'blue'},data:{revision:2}});
   await start();await settle();const data=await (await call('GET')).json();
   expect(data.previews.find((p:any)=>p.modelKey==='qwen3-vl-8b-caption').stale).toBe(false);expect(data.previews.find((p:any)=>p.modelKey==='qwen3-vl-32b-runpod').stale).toBe(true);
   expect(new Set(data.previews.map((p:any)=>p.inputFingerprint)).size).toBe(2);
 });
 it('recovers queued comparisons from a previous process without automatically running',async()=>{
   await start();await settle();await db.tagModelPreview.updateMany({data:{status:'queued',instanceId:'previous-process',resultJson:null}});
   expect((await get()).errorCode).toBe('INTERRUPTED');
 });

 it('accepts every advertised model together and rejects requests exceeding the registry',async()=>{
   const ids=TAG_MODELS.map(model=>model.id);expect(ids).toHaveLength(2);
   const response=await call('POST','asset-a',{requestKey:randomUUID(),modelIds:ids});
   expect(response.status).toBe(202);await settle();
   const saved=(await (await call('GET')).json()).previews;
   expect(saved).toHaveLength(ids.length);expect(saved.every((row:any)=>row.status==='completed')).toBe(true);
   expect(new Set(saved.map((row:any)=>row.modelKey))).toEqual(new Set(ids));
   const count=mocks.recognize.mock.calls.length;
   expect((await call('POST','asset-a',{requestKey:randomUUID(),modelIds:[...ids,'extra']})).status).toBe(400);
   expect(mocks.recognize).toHaveBeenCalledTimes(count);
 });

 it('excludes retired previews before parsing their output and retains historical storage',async()=>{
   await start();await settle();const current=await db.tagModelPreview.findFirstOrThrow();
   for(const modelKey of ['gemma4-e2b-qat','qwen35-4b-heretic','joycaption-beta-one-8b']) {
     await db.tagModelPreview.create({data:{...current,id:randomUUID(),modelKey,comparisonId:'retired-batch',createdAt:new Date('2099-01-01'),resultJson:'not-json'}});
   }
   const response=await call('GET');expect(response.status).toBe(200);const data=await response.json();
   expect(data.models.map((m:any)=>m.id)).toEqual(['qwen3-vl-8b-caption','qwen3-vl-32b-runpod']);
   expect(data.previews).toHaveLength(1);expect(data.previews[0].modelKey).toBe('qwen3-vl-8b-caption');
   expect(await db.tagModelPreview.count()).toBe(4);
   await start();await settle();expect(await db.tagModelPreview.count()).toBe(4);
 });

});
