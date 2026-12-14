---
id: ENGUI-650
title: Durable Gallery thumbnails and Showdown backfill
status: Done
priority: high
---
Owner15586 approved common derivative processing after audit15578. Create persistent, scoped queue with transactional insert triggers, bounded retries, lease recovery and source-version protection. Process missing Showdown image derivatives only in initial repair; new Gallery items handled from every source without MCP/Desktop contract changes. Preserve originals, tags, video covers and completed thumbnails. Fix image thumbnail-only visual-index invalidation. Synthetic regression tests; production diagnostics counts/sizes only. Build, commit/push, guarded service restart, one previous build rollback and additive database backup.

Validation:26 isolated tests passed; Chromium/WebKit confirm grid requests only thumbnail. Production build passes, lint0 errors;69 pre-existing type diagnostics (70 baseline), no new application diagnostics. Two unchanged endpoint errors differ only in generated Prisma property order. Ready for guarded deployment and Showdown-only historical backfill.

Deployed 5c30cb27220207169e004aad2c39d5b7937c8e2d / build onF6NAUTHgX6KgR6YpjLI. Backfill completed 1209 missing Showdown thumbnails; missing0, failed0. Median thumbnail 24.8KiB. Original references and all existing visual tags/index versions unchanged; no repeat inference. Queue persists for new Gallery saves. One previous649 build retained; obsolete648/Swin rollback artifacts and disposable staging/testDB removed. Free 484.04GiB. Agent did not inspect owner media or results.
