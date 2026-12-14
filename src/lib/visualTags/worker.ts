import { randomUUID, createHash } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import fs from 'node:fs';
import sharp from 'sharp';
import { prisma } from '@/lib/prisma';
import { withWorkspaceMaintenance } from '@/lib/workspaces/context';
import { prepareVisualInput } from '@/lib/visualInput/media';
import { reserveVisionTask, releaseVisionTask } from '@/lib/visionTaskLock';
import { rows, exec } from './db';
import { ResidentTagger } from './resident';
type Item = { generationId: string; workspaceId: string; assetId: string; version: number; attempts: number; threshold: number };
type Runtime = { owner: string; started: boolean; busy: boolean; resident: ResidentTagger | null; held: boolean; idleSince: number; workspaceId?: string };
const global = globalThis as typeof globalThis & { visualIndexWorker?: Runtime };
const state = global.visualIndexWorker ??= { owner: randomUUID(), started: false, busy: false, resident: null, held: false, idleSince: 0 };
function release() { state.resident?.stop(); state.resident = null; if (state.held) releaseVisionTask(state.owner); state.held = false; }
export function stopVisualIndexModel(workspaceId?: string) { if(!workspaceId || state.workspaceId===workspaceId)release(); }
export async function publishReadyGenerations() {
  const generations = await rows<{ id: string; workspaceId: string }>("SELECT g.id,g.workspaceId FROM visual_tag_generations g JOIN visual_tag_settings s ON s.buildingId=g.id AND s.workspaceId=g.workspaceId JOIN workspaces w ON w.id=g.workspaceId WHERE g.status='building' AND s.enabled=1 AND w.lifecycle='active'");
  let published=false;
  for (const g of generations) await prisma.$transaction(async tx => {
    const incomplete = await tx.$queryRawUnsafe<{ count: bigint }[]>("SELECT COUNT(*) AS count FROM visual_tag_items i JOIN gallery_assets a ON a.id=i.assetId AND a.workspaceId=i.workspaceId WHERE i.generationId=? AND i.workspaceId=? AND a.trashed=0 AND i.status<>'completed'", g.id, g.workspaceId);
    if (Number(incomplete[0].count)) return;
    const changed = await tx.$executeRawUnsafe("UPDATE visual_tag_generations SET status='active',publishedAt=? WHERE id=? AND workspaceId=? AND status='building'", Date.now(), g.id, g.workspaceId);
    if (!changed) return;
    published=true;
    await tx.$executeRawUnsafe("INSERT OR IGNORE INTO visual_tag_archive(workspaceId,assetId,userTags,autoTags) SELECT workspaceId,id,userTags,autoTags FROM gallery_assets WHERE workspaceId=? AND trashed=0 AND type IN ('image','video')", g.workspaceId);
    await tx.$executeRawUnsafe("UPDATE visual_tag_generations SET status='replaced' WHERE workspaceId=? AND id=(SELECT activeId FROM visual_tag_settings WHERE workspaceId=?)", g.workspaceId, g.workspaceId);
    await tx.$executeRawUnsafe('UPDATE visual_tag_settings SET previousId=activeId,activeId=?,buildingId=NULL,revision=revision+1 WHERE workspaceId=? AND buildingId=?', g.id, g.workspaceId, g.id);
    await tx.$executeRawUnsafe("UPDATE gallery_assets SET userTags='[]',autoTags='[]' WHERE workspaceId=? AND trashed=0 AND type IN ('image','video')", g.workspaceId);
  });
  if(published){await exec('ANALYZE visual_asset_tags');await exec('ANALYZE visual_tag_items');await exec('ANALYZE gallery_visual_page');}
}
export async function commitResult(item: Item, values: number[], sourceHash: string, durationMs: number, width: number, height: number) {
  if (values.length !== 10861 || values.some(n => !Number.isFinite(n) || n < 0 || n > 1)) throw new Error('INVALID_OUTPUT');
  const vector = Buffer.alloc(values.length * 4); values.forEach((value,i) => vector.writeFloatLE(value,i*4));
  const packed = deflateSync(vector, { level: 1 });
  await prisma.$transaction(async tx => {
    const saved = await tx.$executeRawUnsafe("UPDATE visual_tag_items SET status='completed',leaseOwner=NULL,leaseUntil=0,errorCode=NULL,sourceHash=?,scores=?,durationMs=?,updatedAt=? WHERE workspaceId=? AND generationId=? AND assetId=? AND version=? AND status='running' AND leaseOwner=? AND EXISTS(SELECT 1 FROM visual_tag_generations g JOIN workspaces w ON w.id=g.workspaceId WHERE g.id=? AND g.workspaceId=? AND g.status IN ('active','building') AND w.lifecycle='active') AND EXISTS(SELECT 1 FROM gallery_assets a WHERE a.id=? AND a.workspaceId=? AND a.trashed=0)", sourceHash, packed, durationMs, Date.now(), item.workspaceId, item.generationId, item.assetId, item.version, state.owner, item.generationId, item.workspaceId, item.assetId, item.workspaceId);
    if (!saved) return;
    await tx.$executeRawUnsafe('DELETE FROM visual_asset_tags WHERE workspaceId=? AND generationId=? AND assetId=?', item.workspaceId, item.generationId, item.assetId);
    const matched = values.map((value,tagId) => ({ value, tagId })).filter(row => row.value >= item.threshold);
    for (let i=0;i<matched.length;i+=150) {
      const part = matched.slice(i,i+150);
      await tx.$executeRawUnsafe('INSERT INTO visual_asset_tags(workspaceId,generationId,assetId,tagId,score) VALUES ' + part.map(() => '(?,?,?,?,?)').join(','), ...part.flatMap(row => [item.workspaceId,item.generationId,item.assetId,row.tagId,row.value]));
    }
    await tx.$executeRawUnsafe('INSERT INTO gallery_search_meta(assetId,workspaceId,width,height,orientation) VALUES(?,?,?,?,?) ON CONFLICT(assetId) DO UPDATE SET width=excluded.width,height=excluded.height,orientation=excluded.orientation WHERE gallery_search_meta.workspaceId=excluded.workspaceId', item.assetId,item.workspaceId,width,height,width>=height?'landscape':'portrait');
    await tx.$executeRawUnsafe('UPDATE visual_tag_settings SET revision=revision+1 WHERE workspaceId=?', item.workspaceId);
  });
}
export async function runIndexTick() {
  if (state.busy) return; state.busy = true;
  try {
    await exec("UPDATE visual_tag_items SET status='queued',leaseOwner=NULL,leaseUntil=0 WHERE status='running' AND leaseUntil<?",Date.now());
    await publishReadyGenerations();
    if (fs.existsSync('/tmp/engui-helper-mode.lock')) { release(); return; }
    const candidates = await rows<Item>("SELECT i.generationId,i.workspaceId,i.assetId,i.version,i.attempts,g.threshold FROM visual_tag_items i JOIN visual_tag_generations g ON g.id=i.generationId AND g.workspaceId=i.workspaceId JOIN visual_tag_settings s ON s.workspaceId=i.workspaceId JOIN gallery_assets a ON a.id=i.assetId AND a.workspaceId=i.workspaceId JOIN workspaces w ON w.id=i.workspaceId WHERE s.enabled=1 AND g.id IN(s.activeId,s.buildingId) AND g.status IN ('building','active') AND w.lifecycle='active' AND a.trashed=0 AND i.status='queued' AND i.nextAttempt<=? ORDER BY CASE WHEN g.status='active' THEN 0 ELSE 1 END,i.nextAttempt,i.assetId LIMIT 1",Date.now());
    const item = candidates[0];
    if (!item) { if (!state.idleSince) state.idleSince=Date.now(); if (Date.now()-state.idleSince>5000) release(); return; }
    state.idleSince=0;
    if (!state.held) { if (!reserveVisionTask(state.owner)) return; state.held=true; }
    const claimed = await exec("UPDATE visual_tag_items SET status='running',attempts=attempts+1,leaseOwner=?,leaseUntil=?,updatedAt=? WHERE workspaceId=? AND generationId=? AND assetId=? AND version=? AND status='queued'",state.owner,Date.now()+150000,Date.now(),item.workspaceId,item.generationId,item.assetId,item.version);
    if (!claimed) return;
    state.workspaceId=item.workspaceId;
    const started=Date.now(); const controller=new AbortController(); const timer=setTimeout(()=>controller.abort(),125000); timer.unref?.();
    try {
      await withWorkspaceMaintenance(item.workspaceId, async () => {
        const source = await prisma.galleryAsset.findFirst({where:{id:item.assetId,workspaceId:item.workspaceId,trashed:false,type:{in:['image','video']}},select:{type:true,originalUrl:true,thumbnailUrl:true}});
        if (!source) throw new Error('SOURCE_UNAVAILABLE');
        const url=source.type==='video'?source.thumbnailUrl:source.originalUrl;
        if (!url) throw new Error('COVER_NOT_READY');
        const image=await prepareVisualInput(url,false,controller.signal);
        const bytes=Buffer.from(image.split(',')[1],'base64'); const metadata=await sharp(bytes).metadata();
        state.resident ??= new ResidentTagger(); const result=await state.resident.run(image,controller.signal);
        await commitResult(item,result.values,createHash('sha256').update(bytes).digest('hex'),Date.now()-started,metadata.width||0,metadata.height||0);
      });
    } catch (error) {
      const message=error instanceof Error?error.message:'';
      const code=['COVER_NOT_READY','SOURCE_UNAVAILABLE','MODEL_UNAVAILABLE','INVALID_OUTPUT'].includes(message)?message:'MEDIA_UNAVAILABLE';
      const updated = await exec("UPDATE visual_tag_items SET status=?,errorCode=?,leaseOwner=NULL,leaseUntil=0,nextAttempt=?,updatedAt=? WHERE workspaceId=? AND generationId=? AND assetId=? AND version=? AND status='running' AND leaseOwner=?",item.attempts>=2?'failed':'queued',code,Date.now()+30000*(item.attempts+1),Date.now(),item.workspaceId,item.generationId,item.assetId,item.version,state.owner);
      if (updated && code==='MODEL_UNAVAILABLE') { release(); await exec("UPDATE visual_tag_generations SET status='paused',errorCode=? WHERE id=? AND workspaceId=?",code,item.generationId,item.workspaceId); }
    } finally { clearTimeout(timer); }
  } finally { state.busy=false; }
}
export function startVisualIndexWorker() {
  if (state.started || process.env.ENGUI_ISOLATED_VALIDATION==='1') return;
  state.started=true;
  const cycle=async()=>{ try {await runIndexTick();} catch {release();} finally { const timer=setTimeout(cycle,state.held&&!state.idleSince?10:1000);timer.unref?.(); } };
  void cycle();
}
