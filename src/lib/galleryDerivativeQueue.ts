import { randomUUID } from 'node:crypto';
import { prisma } from '@/lib/prisma';
import { requireWorkspaceId, withWorkspaceMaintenance } from '@/lib/workspaces/context';
import { withWorkspaceActivity } from '@/lib/workspaces/activity';
import { buildGalleryDerivativeFiles } from '@/lib/galleryDerivatives';

type Job = { assetId: string; workspaceId: string; version: number; attempts: number };
const shared = globalThis as typeof globalThis & { galleryDerivativeWorker?: { started: boolean; busy: boolean } };
const state = shared.galleryDerivativeWorker ??= { started: false, busy: false };
const rows = <T>(sql: string, ...args: unknown[]) => prisma.$queryRawUnsafe<T[]>(sql, ...args);
const exec = (sql: string, ...args: unknown[]) => prisma.$executeRawUnsafe(sql, ...args);
const leaseMs = 180000;

export async function enqueueGalleryDerivative(assetId: string, retry = false) {
  const workspaceId = requireWorkspaceId();
  await exec(`INSERT OR IGNORE INTO gallery_derivative_jobs(assetId,workspaceId)
    SELECT id,workspaceId FROM gallery_assets WHERE id=? AND workspaceId=? AND trashed=0 AND type IN ('image','video')`, assetId, workspaceId);
  if (retry) await exec("UPDATE gallery_derivative_jobs SET status='queued',attempts=0,nextAttempt=0,errorCode=NULL WHERE assetId=? AND workspaceId=? AND status IN ('failed','cancelled','completed')", assetId, workspaceId);
}

/** One durable job. Same claim path is used by the worker and explicit repair API. */
export async function runGalleryDerivativeTick(target?: { assetId: string; workspaceId: string }) {
  if (state.busy) return false;
  state.busy = true;
  try {
    await exec("UPDATE gallery_derivative_jobs SET status=CASE WHEN attempts>=3 THEN 'failed' ELSE 'queued' END,leaseOwner=NULL,leaseUntil=0,errorCode='INTERRUPTED' WHERE status='running' AND leaseUntil<?", Date.now());
    await exec("UPDATE gallery_assets SET derivativeStatus='failed' WHERE derivativeStatus='processing' AND EXISTS(SELECT 1 FROM gallery_derivative_jobs j WHERE j.assetId=gallery_assets.id AND j.workspaceId=gallery_assets.workspaceId AND j.status='failed' AND j.errorCode='INTERRUPTED')");
    const jobs = await rows<Job>(`SELECT j.assetId,j.workspaceId,j.version,j.attempts FROM gallery_derivative_jobs j
      JOIN gallery_assets a ON a.id=j.assetId AND a.workspaceId=j.workspaceId JOIN workspaces w ON w.id=j.workspaceId
      WHERE j.status='queued' AND j.nextAttempt<=? AND a.trashed=0 AND w.lifecycle='active'
      ${target ? 'AND j.assetId=? AND j.workspaceId=?' : ''} ORDER BY j.nextAttempt,j.assetId LIMIT 1`, Date.now(), ...(target ? [target.assetId,target.workspaceId] : []));
    const job=jobs[0]; if (!job) return false;
    const token=randomUUID();
    const claimed=await exec("UPDATE gallery_derivative_jobs SET status='running',attempts=attempts+1,leaseOwner=?,leaseUntil=? WHERE assetId=? AND workspaceId=? AND version=? AND status='queued'", token,Date.now()+leaseMs,job.assetId,job.workspaceId,job.version);
    if (!claimed) return false;
    const heartbeat=setInterval(()=>{void exec("UPDATE gallery_derivative_jobs SET leaseUntil=? WHERE assetId=? AND workspaceId=? AND version=? AND leaseOwner=? AND status='running'",Date.now()+leaseMs,job.assetId,job.workspaceId,job.version,token).catch(()=>undefined);},30000);
    heartbeat.unref?.();
    try {
      await withWorkspaceMaintenance(job.workspaceId,()=>withWorkspaceActivity(job.workspaceId,'galleryDerivatives',async()=>{
        const source=await prisma.galleryAsset.findFirst({where:{id:job.assetId,workspaceId:job.workspaceId,trashed:false},select:{id:true,workspaceId:true,type:true,originalUrl:true,previewUrl:true,thumbnailUrl:true,contentHash:true}});
        if (!source) throw new Error('SOURCE_UNAVAILABLE');
        await exec("UPDATE gallery_assets SET derivativeStatus='processing' WHERE id=? AND workspaceId=? AND EXISTS(SELECT 1 FROM gallery_derivative_jobs WHERE assetId=? AND leaseOwner=? AND version=?)",job.assetId,job.workspaceId,job.assetId,token,job.version);
        // Unique output names prevent a stale worker from overwriting newer files.
        const generated=await buildGalleryDerivativeFiles(source,token);
        await prisma.$transaction(async tx=>{
          const saved=await tx.$executeRawUnsafe(`UPDATE gallery_derivative_jobs SET status='completed',leaseOwner=NULL,leaseUntil=0,errorCode=NULL
            WHERE assetId=? AND workspaceId=? AND version=? AND leaseOwner=? AND status='running'
            AND EXISTS(SELECT 1 FROM gallery_assets a JOIN workspaces w ON w.id=a.workspaceId WHERE a.id=? AND a.workspaceId=? AND a.trashed=0 AND a.originalUrl=? AND a.contentHash IS ? AND w.lifecycle='active')`,job.assetId,job.workspaceId,job.version,token,job.assetId,job.workspaceId,source.originalUrl,source.contentHash);
          if (!saved) return;
          await tx.galleryAsset.update({where:{id:job.assetId},data:{...generated,derivativeStatus:'completed'}});
        });
      }));
    } catch (error) {
      const message=error instanceof Error?error.message:'';
      const code=['SOURCE_UNAVAILABLE','FFMPEG_UNAVAILABLE','UNSUPPORTED_MEDIA'].includes(message)?message:'DERIVATIVE_FAILED';
      await prisma.$transaction(async tx=>{
        const failed=await tx.$executeRawUnsafe("UPDATE gallery_derivative_jobs SET status=?,errorCode=?,nextAttempt=?,leaseOwner=NULL,leaseUntil=0 WHERE assetId=? AND workspaceId=? AND version=? AND leaseOwner=? AND status='running'",job.attempts>=2?'failed':'queued',code,Date.now()+30000*(job.attempts+1),job.assetId,job.workspaceId,job.version,token);
        if(failed)await tx.$executeRawUnsafe("UPDATE gallery_assets SET derivativeStatus=? WHERE id=? AND workspaceId=?",job.attempts>=2?'failed':'pending',job.assetId,job.workspaceId);
      });
    } finally {clearInterval(heartbeat);}
    return true;
  } finally {state.busy=false;}
}

export function startGalleryDerivativeWorker() {
  if(state.started||process.env.ENGUI_ISOLATED_VALIDATION==='1')return;
  state.started=true;
  const cycle=async()=>{
    let worked=false;
    try {worked=await runGalleryDerivativeTick();} catch { /* No content-bearing exception logging. Retry durable queue. */ }
    finally {const timer=setTimeout(cycle,worked?50:2000);timer.unref?.();}
  };
  void cycle();
}
