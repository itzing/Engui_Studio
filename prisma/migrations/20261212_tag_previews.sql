CREATE TABLE IF NOT EXISTS "tag_previews" (
 "id" TEXT NOT NULL PRIMARY KEY, "workspaceId" TEXT NOT NULL, "assetId" TEXT NOT NULL,
 "requestKey" TEXT NOT NULL, "instanceId" TEXT NOT NULL, "status" TEXT NOT NULL, "errorCode" TEXT,
 "vocabularyHash" TEXT NOT NULL, "assetHash" TEXT NOT NULL, "model" TEXT NOT NULL, "ruleVersion" TEXT NOT NULL,
 "resultJson" TEXT, "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" DATETIME NOT NULL,
 FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 FOREIGN KEY ("assetId") REFERENCES "gallery_assets"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "tag_previews_assetId_key" ON "tag_previews"("assetId");
CREATE INDEX IF NOT EXISTS "tag_previews_workspaceId_status_idx" ON "tag_previews"("workspaceId", "status");
