# Gallery derivative queue

ENGUI-650, owner15586. Common backend repair; no Desktop/MCP tool contract changes.

## Behavior

Gallery inserts create a durable `gallery_derivative_jobs` record within the saving transaction. This covers MCP preservation, uploads and UI paths without relying on each caller to remember a callback. Completed imports with a distinct thumbnail, audio and trashed new entries are skipped. The single-concurrency worker starts from instrumentation, handles active workspaces only, and uses a renewable lease with bounded retries (three attempts). Jobs and failures survive restarts. Source replacement or trash/restore increments the job version, invalidating stale completion. Generated filenames are attempt-specific, and asset URL updates are committed only after both outputs are complete and the current source/lease is confirmed.

Images: 480x480 WebP thumbnail (quality76) and max1600 WebP preview (quality82), original untouched. Video: existing first-frame JPEG behavior. Missing input/FFmpeg is a retryable failure, never a successful thumbnail URL pointing at the original. Existing explicit backfill API shares the queue claim and returns current status if another job is in progress. Errors are sanitized codes; no source URLs or payloads are logged.

Visual indexing uses the original image, so an image thumbnail-only update must not invalidate tags. Video-cover updates still invalidate video recognition normally. The migration corrects this distinction before any backfill runs.

## Deployment/backfill

Apply additive `20261214_gallery_derivative_queue.sql` after the visual-index migration. The migration does not enqueue historical workspaces. For the owner-approved Showdown repair, enqueue only non-trashed images whose thumbnail is absent/equal to original; preserve completed thumbnails and video covers. New inserts automatically enqueue across active workspaces. No mass retagging or owner content inspection.

Rollback: previous application build; stop the derivative worker with the old build, retain the additive queue and successfully generated files. Originals/recognition records remain intact. Private pre-migration DB backup is retained separately, not restored over subsequent user changes.

Checks use an isolated SQLite schema and synthetic media. Production verification is counts/statuses, file sizes and private internal tag-integrity comparison (booleans only).
