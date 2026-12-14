PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS visual_tag_settings (workspaceId TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE, activeId TEXT, buildingId TEXT, previousId TEXT, enabled INTEGER NOT NULL DEFAULT 1, revision INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS visual_tag_generations (id TEXT PRIMARY KEY, workspaceId TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, modelRevision TEXT NOT NULL, threshold REAL NOT NULL, status TEXT NOT NULL, createdAt REAL NOT NULL, publishedAt REAL, errorCode TEXT);
CREATE INDEX IF NOT EXISTS visual_generations_workspace ON visual_tag_generations(workspaceId,status);
CREATE TABLE IF NOT EXISTS visual_tag_terms (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, normalized TEXT NOT NULL UNIQUE, category TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS visual_tag_items (generationId TEXT NOT NULL REFERENCES visual_tag_generations(id) ON DELETE CASCADE, assetId TEXT NOT NULL REFERENCES gallery_assets(id) ON DELETE CASCADE, workspaceId TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, status TEXT NOT NULL DEFAULT 'queued', attempts INTEGER NOT NULL DEFAULT 0, version INTEGER NOT NULL DEFAULT 0, leaseOwner TEXT, leaseUntil REAL NOT NULL DEFAULT 0, nextAttempt REAL NOT NULL DEFAULT 0, errorCode TEXT, sourceHash TEXT, scores BLOB, durationMs REAL, updatedAt REAL NOT NULL DEFAULT 0, PRIMARY KEY(generationId,assetId));
CREATE INDEX IF NOT EXISTS visual_items_queue ON visual_tag_items(status,nextAttempt,leaseUntil);
CREATE INDEX IF NOT EXISTS visual_items_workspace ON visual_tag_items(workspaceId,generationId,status,assetId);
CREATE TABLE IF NOT EXISTS visual_asset_tags (workspaceId TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, generationId TEXT NOT NULL REFERENCES visual_tag_generations(id) ON DELETE CASCADE, assetId TEXT NOT NULL REFERENCES gallery_assets(id) ON DELETE CASCADE, tagId INTEGER NOT NULL REFERENCES visual_tag_terms(id), score REAL NOT NULL, PRIMARY KEY(generationId,assetId,tagId));
CREATE INDEX IF NOT EXISTS visual_tags_lookup ON visual_asset_tags(workspaceId,generationId,tagId,assetId);
CREATE TABLE IF NOT EXISTS visual_tag_archive (workspaceId TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, assetId TEXT PRIMARY KEY REFERENCES gallery_assets(id) ON DELETE CASCADE, userTags TEXT, autoTags TEXT);
CREATE TABLE IF NOT EXISTS gallery_search_meta (assetId TEXT PRIMARY KEY REFERENCES gallery_assets(id) ON DELETE CASCADE, workspaceId TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, width INTEGER, height INTEGER, orientation TEXT NOT NULL DEFAULT 'unknown');
CREATE INDEX IF NOT EXISTS gallery_meta_orientation ON gallery_search_meta(workspaceId,orientation,assetId);
CREATE TABLE IF NOT EXISTS gallery_tag_feeds (id TEXT PRIMARY KEY, workspaceId TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, name TEXT NOT NULL, query TEXT NOT NULL, optionsJson TEXT NOT NULL DEFAULT '{}', createdAt REAL NOT NULL, updatedAt REAL NOT NULL);
CREATE INDEX IF NOT EXISTS gallery_feeds_workspace ON gallery_tag_feeds(workspaceId,updatedAt);
CREATE INDEX IF NOT EXISTS gallery_visual_page ON gallery_assets(workspaceId,trashed,bucket,addedToGalleryAt DESC,id DESC);
CREATE TRIGGER IF NOT EXISTS visual_enqueue_insert AFTER INSERT ON gallery_assets WHEN NEW.type IN ('image','video') AND NEW.trashed=0 BEGIN
 INSERT OR IGNORE INTO visual_tag_items(generationId,assetId,workspaceId)
 SELECT g.id,NEW.id,NEW.workspaceId FROM visual_tag_generations g JOIN visual_tag_settings s ON s.workspaceId=g.workspaceId WHERE g.workspaceId=NEW.workspaceId AND s.enabled=1 AND g.id IN(s.activeId,s.buildingId) AND g.status IN('active','building','paused');
END;
CREATE TRIGGER IF NOT EXISTS visual_enqueue_change AFTER UPDATE OF originalUrl,thumbnailUrl,contentHash,trashed ON gallery_assets WHEN NEW.type IN ('image','video') AND NEW.trashed=0 AND (OLD.trashed<>NEW.trashed OR OLD.originalUrl IS NOT NEW.originalUrl OR OLD.thumbnailUrl IS NOT NEW.thumbnailUrl OR OLD.contentHash IS NOT NEW.contentHash) BEGIN
 INSERT OR IGNORE INTO visual_tag_items(generationId,assetId,workspaceId)
 SELECT g.id,NEW.id,NEW.workspaceId FROM visual_tag_generations g JOIN visual_tag_settings s ON s.workspaceId=g.workspaceId WHERE g.workspaceId=NEW.workspaceId AND s.enabled=1 AND g.id IN(s.activeId,s.buildingId) AND g.status IN('active','building','paused');
 UPDATE visual_tag_items SET status='queued',attempts=0,version=version+1,leaseOwner=NULL,leaseUntil=0,nextAttempt=0,errorCode=NULL,scores=NULL WHERE assetId=NEW.id AND workspaceId=NEW.workspaceId AND generationId IN (SELECT activeId FROM visual_tag_settings WHERE workspaceId=NEW.workspaceId UNION SELECT buildingId FROM visual_tag_settings WHERE workspaceId=NEW.workspaceId);
 DELETE FROM visual_asset_tags WHERE assetId=NEW.id AND workspaceId=NEW.workspaceId AND generationId IN (SELECT activeId FROM visual_tag_settings WHERE workspaceId=NEW.workspaceId UNION SELECT buildingId FROM visual_tag_settings WHERE workspaceId=NEW.workspaceId);
 UPDATE visual_tag_settings SET revision=revision+1 WHERE workspaceId=NEW.workspaceId;
END;
CREATE TRIGGER IF NOT EXISTS visual_gallery_invalidate AFTER UPDATE OF favorited,trashed,bucket ON gallery_assets BEGIN
 UPDATE visual_tag_settings SET revision=revision+1 WHERE workspaceId=NEW.workspaceId;
END;
CREATE TRIGGER IF NOT EXISTS visual_gallery_delete AFTER DELETE ON gallery_assets BEGIN
 UPDATE visual_tag_settings SET revision=revision+1 WHERE workspaceId=OLD.workspaceId;
END;
-- Prevent legacy/stale clients from resurrecting old tags after activation. Archive remains private.
CREATE TRIGGER IF NOT EXISTS visual_no_legacy_tags AFTER UPDATE OF userTags,autoTags ON gallery_assets WHEN EXISTS(SELECT 1 FROM visual_tag_settings WHERE workspaceId=NEW.workspaceId AND activeId IS NOT NULL AND enabled=1) AND (COALESCE(NEW.userTags,'[]')<>'[]' OR COALESCE(NEW.autoTags,'[]')<>'[]') BEGIN
 UPDATE gallery_assets SET userTags='[]',autoTags='[]' WHERE id=NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS visual_no_legacy_insert AFTER INSERT ON gallery_assets WHEN NEW.type IN ('image','video') AND EXISTS(SELECT 1 FROM visual_tag_settings WHERE workspaceId=NEW.workspaceId AND activeId IS NOT NULL AND enabled=1) BEGIN
 INSERT OR IGNORE INTO visual_tag_archive(workspaceId,assetId,userTags,autoTags) VALUES(NEW.workspaceId,NEW.id,NEW.userTags,NEW.autoTags);
 UPDATE gallery_assets SET userTags='[]',autoTags='[]' WHERE id=NEW.id;
END;
