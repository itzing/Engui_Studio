-- CreateTable
CREATE TABLE "joy_tag_runs" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "targetKey" TEXT NOT NULL,
    "assetId" TEXT,
    "jobId" TEXT,
    "outputId" TEXT NOT NULL,
    "requestKey" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "sourceHash" TEXT NOT NULL,
    "instanceId" TEXT NOT NULL,
    "resultJson" TEXT,
    "status" TEXT NOT NULL,
    "errorCode" TEXT,
    "durationMs" INTEGER,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "joy_tag_runs_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "joy_tag_runs_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "gallery_assets" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "joy_tag_runs_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "jobs" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "joy_tag_runs_workspaceId_targetKey_createdAt_idx" ON "joy_tag_runs"("workspaceId", "targetKey", "createdAt");

-- CreateIndex
CREATE INDEX "joy_tag_runs_status_instanceId_idx" ON "joy_tag_runs"("status", "instanceId");

-- CreateIndex
CREATE UNIQUE INDEX "joy_tag_runs_workspaceId_requestKey_key" ON "joy_tag_runs"("workspaceId", "requestKey");

