PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS gallery_derivative_jobs (
 assetId TEXT PRIMARY KEY REFERENCES gallery_assets(id) ON DELETE CASCADE,
 workspaceId TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 status TEXT NOT NULL DEFAULT 'queued', version INTEGER NOT NULL DEFAULT 0,
 attempts INTEGER NOT NULL DEFAULT 0, nextAttempt REAL NOT NULL DEFAULT 0,
 leaseOwner TEXT, leaseUntil REAL NOT NULL DEFAULT 0, errorCode TEXT
);
CREATE INDEX IF NOT EXISTS gallery_derivative_queue ON gallery_derivative_jobs(status,nextAttempt,leaseUntil);
CREATE INDEX IF NOT EXISTS gallery_derivative_workspace ON gallery_derivative_jobs(workspaceId,status);
-- Triggers execute in the saving transaction: rolled-back saves never leave jobs.
CREATE TRIGGER IF NOT EXISTS gallery_derivative_insert AFTER INSERT ON gallery_assets
WHEN NEW.type IN ('image','video') AND NEW.trashed=0 AND (NEW.derivativeStatus<>'completed' OR NEW.thumbnailUrl IS NULL OR NEW.thumbnailUrl=NEW.originalUrl) BEGIN
 INSERT OR IGNORE INTO gallery_derivative_jobs(assetId,workspaceId) VALUES(NEW.id,NEW.workspaceId);
END;
CREATE TRIGGER IF NOT EXISTS gallery_derivative_change AFTER UPDATE OF originalUrl,contentHash,trashed ON gallery_assets
WHEN NEW.type IN ('image','video') AND (OLD.originalUrl IS NOT NEW.originalUrl OR OLD.contentHash IS NOT NEW.contentHash OR OLD.trashed<>NEW.trashed) BEGIN
 INSERT OR IGNORE INTO gallery_derivative_jobs(assetId,workspaceId) VALUES(NEW.id,NEW.workspaceId);
 UPDATE gallery_derivative_jobs SET status=CASE WHEN NEW.trashed=1 THEN 'cancelled' ELSE 'queued' END,version=version+1,attempts=0,nextAttempt=0,leaseOwner=NULL,leaseUntil=0,errorCode=NULL WHERE assetId=NEW.id AND workspaceId=NEW.workspaceId;
 UPDATE gallery_assets SET derivativeStatus='pending' WHERE id=NEW.id AND NEW.trashed=0;
END;
-- Image inference uses the original, not its display thumbnail. A thumbnail-only
-- repair must not discard completed tags. Video cover changes still invalidate.
DROP TRIGGER IF EXISTS visual_enqueue_change;
CREATE TRIGGER visual_enqueue_change AFTER UPDATE OF originalUrl,thumbnailUrl,contentHash,trashed ON gallery_assets WHEN NEW.type IN ('image','video') AND NEW.trashed=0 AND (OLD.trashed<>NEW.trashed OR OLD.originalUrl IS NOT NEW.originalUrl OR (NEW.type='video' AND OLD.thumbnailUrl IS NOT NEW.thumbnailUrl) OR OLD.contentHash IS NOT NEW.contentHash) BEGIN
 INSERT OR IGNORE INTO visual_tag_items(generationId,assetId,workspaceId)
 SELECT g.id,NEW.id,NEW.workspaceId FROM visual_tag_generations g JOIN visual_tag_settings s ON s.workspaceId=g.workspaceId WHERE g.workspaceId=NEW.workspaceId AND s.enabled=1 AND g.id IN(s.activeId,s.buildingId) AND g.status IN('active','building','paused');
 UPDATE visual_tag_items SET status='queued',attempts=0,version=version+1,leaseOwner=NULL,leaseUntil=0,nextAttempt=0,errorCode=NULL,scores=NULL WHERE assetId=NEW.id AND workspaceId=NEW.workspaceId AND generationId IN (SELECT activeId FROM visual_tag_settings WHERE workspaceId=NEW.workspaceId UNION SELECT buildingId FROM visual_tag_settings WHERE workspaceId=NEW.workspaceId);
 DELETE FROM visual_asset_tags WHERE assetId=NEW.id AND workspaceId=NEW.workspaceId AND generationId IN (SELECT activeId FROM visual_tag_settings WHERE workspaceId=NEW.workspaceId UNION SELECT buildingId FROM visual_tag_settings WHERE workspaceId=NEW.workspaceId);
 UPDATE visual_tag_settings SET revision=revision+1 WHERE workspaceId=NEW.workspaceId;
END;
