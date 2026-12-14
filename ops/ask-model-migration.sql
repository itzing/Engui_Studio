-- CreateTable
CREATE TABLE "ask_model_runs" (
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
    "modelKey" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "answer" TEXT,
    "status" TEXT NOT NULL,
    "errorCode" TEXT,
    "durationMs" INTEGER,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ask_model_runs_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ask_model_runs_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "gallery_assets" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ask_model_runs_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "jobs" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "ask_model_runs_workspaceId_targetKey_createdAt_idx" ON "ask_model_runs"("workspaceId", "targetKey", "createdAt");

-- CreateIndex
CREATE INDEX "ask_model_runs_status_instanceId_idx" ON "ask_model_runs"("status", "instanceId");

-- CreateIndex
CREATE UNIQUE INDEX "ask_model_runs_workspaceId_requestKey_key" ON "ask_model_runs"("workspaceId", "requestKey");

