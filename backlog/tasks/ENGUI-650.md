---
id: ENGUI-650
title: Durable Gallery thumbnails and Showdown backfill
status: In Progress
priority: high
---
Owner15586 approved common derivative processing after audit15578. Create persistent, scoped queue with transactional insert triggers, bounded retries, lease recovery and source-version protection. Process missing Showdown image derivatives only in initial repair; new Gallery items handled from every source without MCP/Desktop contract changes. Preserve originals, tags, video covers and completed thumbnails. Fix image thumbnail-only visual-index invalidation. Synthetic regression tests; production diagnostics counts/sizes only. Build, commit/push, guarded service restart, one previous build rollback and additive database backup.

Validation:26 isolated tests passed; Chromium/WebKit confirm grid requests only thumbnail. Production build passes, lint0 errors;69 pre-existing type diagnostics (70 baseline), no new application diagnostics. Two unchanged endpoint errors differ only in generated Prisma property order. Ready for guarded deployment and Showdown-only historical backfill.
