import { randomUUID } from 'node:crypto';
import { prisma } from '@/lib/prisma';
import { requireWorkspaceId } from '@/lib/workspaces/context';
import { rows, settings, REVISION, DEFAULT_THRESHOLD } from './db';
import { parseTagFilter } from './filter';
export async function startGeneration(threshold = DEFAULT_THRESHOLD) {
  const workspaceId = requireWorkspaceId();
  if (!Number.isFinite(threshold) || threshold < 0.01 || threshold > 1) throw new Error('INVALID_THRESHOLD');
  return prisma.$transaction(async tx => {
    const previous = await tx.$queryRawUnsafe<{ buildingId: string | null }[]>('SELECT buildingId FROM visual_tag_settings WHERE workspaceId=?', workspaceId);
    if (previous[0]?.buildingId) return previous[0].buildingId;
    const id = randomUUID();
    await tx.$executeRawUnsafe('INSERT INTO visual_tag_generations(id,workspaceId,modelRevision,threshold,status,createdAt) VALUES(?,?,?,?,?,?)', id, workspaceId, REVISION, threshold, 'building', Date.now());
    await tx.$executeRawUnsafe('INSERT INTO visual_tag_settings(workspaceId,buildingId,enabled) VALUES(?,?,1) ON CONFLICT(workspaceId) DO UPDATE SET buildingId=excluded.buildingId,enabled=1', workspaceId, id);
    await tx.$executeRawUnsafe("INSERT OR IGNORE INTO visual_tag_archive(workspaceId,assetId,userTags,autoTags) SELECT workspaceId,id,userTags,autoTags FROM gallery_assets WHERE workspaceId=? AND trashed=0 AND type IN ('image','video')", workspaceId);
    await tx.$executeRawUnsafe("INSERT OR IGNORE INTO visual_tag_items(generationId,assetId,workspaceId) SELECT ?,id,workspaceId FROM gallery_assets WHERE workspaceId=? AND trashed=0 AND type IN ('image','video')", id, workspaceId);
    return id;
  });
}
export async function getIndexStatus() {
  const workspaceId = requireWorkspaceId(); const config = await settings(workspaceId);
  const generations = await rows<{ id: string; status: string; threshold: number; createdAt: number; publishedAt: number | null }>('SELECT id,status,threshold,createdAt,publishedAt FROM visual_tag_generations WHERE workspaceId=? ORDER BY createdAt DESC LIMIT 3', workspaceId);
  const counts = await rows<{ generationId: string; status: string; count: bigint }>('SELECT i.generationId,i.status,COUNT(*) AS count FROM visual_tag_items i JOIN gallery_assets a ON a.id=i.assetId AND a.workspaceId=i.workspaceId WHERE i.workspaceId=? AND a.trashed=0 AND i.generationId IN (SELECT id FROM visual_tag_generations WHERE workspaceId=? ORDER BY createdAt DESC LIMIT 3) GROUP BY i.generationId,i.status', workspaceId, workspaceId);
  return { config, generations: generations.map(g => ({ ...g, counts: Object.fromEntries(counts.filter(c => c.generationId === g.id).map(c => [c.status, Number(c.count)])) })) };
}
export async function controlIndex(action: string) {
  const ws = requireWorkspaceId(); const config = await settings(ws); const id = config?.buildingId || config?.activeId;
  if (!config || !id) throw new Error('NOT_STARTED');
  await prisma.$transaction(async tx => {
    // Invalidate in-flight leases before stopping the resident process. Late replies cannot commit.
    if (['pause','cancel','rollback'].includes(action)) await tx.$executeRawUnsafe("UPDATE visual_tag_items SET status='queued',version=version+1,leaseOwner=NULL,leaseUntil=0,nextAttempt=0 WHERE workspaceId=? AND status='running'", ws);
    if (action === 'pause') await tx.$executeRawUnsafe("UPDATE visual_tag_generations SET status='paused' WHERE id=? AND workspaceId=?", id, ws);
    else if (action === 'resume' || action === 'retry') {
      await tx.$executeRawUnsafe('UPDATE visual_tag_generations SET status=?,errorCode=NULL WHERE id=? AND workspaceId=?', config.buildingId === id ? 'building' : 'active', id, ws);
      await tx.$executeRawUnsafe("UPDATE visual_tag_items SET status='queued',attempts=0,errorCode=NULL,nextAttempt=0 WHERE generationId=? AND workspaceId=? AND status='failed'", id, ws);
    } else if (action === 'cancel') {
      if (!config.buildingId) throw new Error('NO_BUILDING_GENERATION');
      await tx.$executeRawUnsafe("UPDATE visual_tag_generations SET status='cancelled' WHERE id=? AND workspaceId=?", config.buildingId, ws);
      await tx.$executeRawUnsafe('UPDATE visual_tag_settings SET buildingId=NULL,enabled=CASE WHEN activeId IS NULL THEN 0 ELSE enabled END WHERE workspaceId=?', ws);
    } else if (action === 'rollback') {
      await tx.$executeRawUnsafe("UPDATE visual_tag_generations SET status='paused' WHERE workspaceId=? AND status IN ('building','active')", ws);
      await tx.$executeRawUnsafe('UPDATE visual_tag_settings SET enabled=0,activeId=NULL,buildingId=NULL,revision=revision+1 WHERE workspaceId=?', ws);
      await tx.$executeRawUnsafe('UPDATE gallery_assets SET userTags=(SELECT userTags FROM visual_tag_archive WHERE assetId=gallery_assets.id AND workspaceId=?),autoTags=(SELECT autoTags FROM visual_tag_archive WHERE assetId=gallery_assets.id AND workspaceId=?) WHERE workspaceId=? AND id IN (SELECT assetId FROM visual_tag_archive WHERE workspaceId=?)', ws, ws, ws, ws);
    } else throw new Error('INVALID_ACTION');
  });
}
export async function listFeeds() { return rows('SELECT id,name,query,optionsJson FROM gallery_tag_feeds WHERE workspaceId=? ORDER BY updatedAt DESC LIMIT 100', requireWorkspaceId()); }
export async function saveFeed(value: { id?: string; name: string; query: string; options?: unknown }) {
  const ws = requireWorkspaceId(); if (typeof value.name !== 'string' || !value.name.trim() || value.name.length > 80 || typeof value.query !== 'string') throw new Error('INVALID_FEED');
  parseTagFilter(value.query); const id = value.id || randomUUID();
  const input = value.options && typeof value.options === 'object' ? value.options as Record<string, unknown> : {};
  const options = Object.fromEntries(['bucket','type','favoritesOnly','includeLandscape','includePortrait'].filter(key => ['string','boolean'].includes(typeof input[key])).map(key => [key, input[key]]));
  const changed = await prisma.$executeRawUnsafe('INSERT INTO gallery_tag_feeds(id,workspaceId,name,query,optionsJson,createdAt,updatedAt) VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,query=excluded.query,optionsJson=excluded.optionsJson,updatedAt=excluded.updatedAt WHERE gallery_tag_feeds.workspaceId=excluded.workspaceId', id, ws, value.name.trim(), value.query, JSON.stringify(options), Date.now(), Date.now());
  if (!changed) throw new Error('FEED_NOT_FOUND');
  return id;
}
