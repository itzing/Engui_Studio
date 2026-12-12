-- Additive only. Existing gallery tags and all other tables are unchanged.
CREATE TABLE IF NOT EXISTS "tag_definitions" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "workspaceId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "normalizedName" TEXT NOT NULL,
  "description" TEXT NOT NULL DEFAULT '',
  "source" TEXT NOT NULL DEFAULT 'visual',
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL,
  CONSTRAINT "tag_definitions_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "tag_definitions_workspaceId_normalizedName_key" ON "tag_definitions"("workspaceId", "normalizedName");
CREATE INDEX IF NOT EXISTS "tag_definitions_workspaceId_enabled_idx" ON "tag_definitions"("workspaceId", "enabled");
