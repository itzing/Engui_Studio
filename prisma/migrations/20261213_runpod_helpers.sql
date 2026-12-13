CREATE TABLE IF NOT EXISTS "helper_runs" (
"id" TEXT NOT NULL PRIMARY KEY, "workspaceId" TEXT NOT NULL, "requestKey" TEXT NOT NULL, "parentKey" TEXT NOT NULL,
"fingerprint" TEXT NOT NULL, "attemptId" TEXT NOT NULL, "endpointId" TEXT NOT NULL, "storageIdentity" TEXT NOT NULL, "remoteId" TEXT, "status" TEXT NOT NULL,
"errorCode" TEXT, "inputKey" TEXT, "responseEnvelope" TEXT, "cancelledAt" DATETIME, "cleanupDone" BOOLEAN NOT NULL DEFAULT false,
"expiresAt" DATETIME NOT NULL, "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" DATETIME NOT NULL,
FOREIGN KEY ("workspaceId") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE);
CREATE UNIQUE INDEX IF NOT EXISTS "helper_runs_workspaceId_requestKey_key" ON "helper_runs"("workspaceId","requestKey");
CREATE INDEX IF NOT EXISTS "helper_runs_status_updatedAt_idx" ON "helper_runs"("status","updatedAt");
CREATE INDEX IF NOT EXISTS "helper_runs_workspaceId_parentKey_idx" ON "helper_runs"("workspaceId","parentKey");
