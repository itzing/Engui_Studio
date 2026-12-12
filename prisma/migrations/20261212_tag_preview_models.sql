-- New comparison storage leaves the old preview table and unique index intact for rollback.
CREATE TABLE IF NOT EXISTS "tag_model_previews" (
 "id" TEXT NOT NULL PRIMARY KEY, "workspaceId" TEXT NOT NULL, "assetId" TEXT NOT NULL,
 "modelKey" TEXT NOT NULL DEFAULT 'qwen3-vl-8b-caption', "modelRevision" TEXT NOT NULL DEFAULT '',
 "comparisonId" TEXT, "startedAt" DATETIME, "durationMs" INTEGER, "loadMs" INTEGER,
 "requestKey" TEXT NOT NULL, "instanceId" TEXT NOT NULL, "status" TEXT NOT NULL, "errorCode" TEXT,
 "vocabularyHash" TEXT NOT NULL, "assetHash" TEXT NOT NULL, "model" TEXT NOT NULL, "ruleVersion" TEXT NOT NULL,
 "resultJson" TEXT, "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" DATETIME NOT NULL,
 FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 FOREIGN KEY ("assetId") REFERENCES "gallery_assets"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "tag_model_previews_assetId_modelKey_key" ON "tag_model_previews"("assetId", "modelKey");
CREATE INDEX IF NOT EXISTS "tag_model_previews_workspaceId_status_idx" ON "tag_model_previews"("workspaceId", "status");
INSERT OR IGNORE INTO "tag_model_previews" ("id","workspaceId","assetId","requestKey","instanceId","status","errorCode","vocabularyHash","assetHash","model","ruleVersion","resultJson","createdAt","updatedAt")
SELECT "id","workspaceId","assetId","requestKey","instanceId","status","errorCode","vocabularyHash","assetHash","model","ruleVersion","resultJson","createdAt","updatedAt" FROM "tag_previews";
