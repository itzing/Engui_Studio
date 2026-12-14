# EVA02 Gallery index (Mobile)

Owner15574, 2026-12-14: use EVA02 only; first enabled workspace **Showdown**. No Desktop/MCP feature extension. Quality is accepted by the owner; implementation tests use artificial inputs exclusively.

## User workflow

Mobile Gallery → **Tag filters & saved feeds**: require all selected labels, match any selected labels, or exclude labels. Matches are exact (case/space canonicalized), not substring matches. `any:a,b -c` is the equivalent search syntax. Conditions, media type, bucket, favorites and orientation can be saved as workspace-specific feeds. Mobile Carousel loads the same saved conditions; Gallery View, shuffle, TikTok and Flow use the common index. Flow fetches 64-entry windows. Desktop continues to use its existing route/settings; MCP is not given recognition output.

Gallery → **EVA02 queue & indexing** (`/m/gallery/index`) shows progress and provides pause/resume, retry failed, cancel a replacement, rebuild at a different score cutoff, and restore the archived pre-transition tags. Gallery Details shows applied search tags or a pending/error state. The separate manual EVA02 preview remains available in Gallery/Job Details. Preview results are not automatically applied.

## Cutover and new items

A generation records the exact model revision and threshold (initially **0.5296**). First build enrolls every non-trashed image/video in all Gallery buckets. Old `userTags` and `autoTags` are privately archived. Existing tags remain active while the replacement builds. Only a complete generation switches the active pointer and clears both legacy fields in one transaction. Failure blocks first activation; an already active generation remains searchable during a rebuild.

SQLite triggers enqueue additions to active/building generations in the same transaction as the Gallery write. Images use `originalUrl`; videos use `thumbnailUrl`. No prompts or video frames are used. Missing covers retry, with an explicit failure after three attempts; a subsequently saved cover automatically resets/requeues the item. Source URL/hash changes and Trash restoration invalidate prior results. Trash and hard deletion are excluded from search/feed selection. Workspace lifecycle is checked before work and commit.

New items appear in the unfiltered Gallery immediately. Pending/failed items do not match tag filters, including exclusion-only queries. A successful result with zero accepted labels is distinct from pending. Successful per-item commit makes an item eligible immediately in the active index.

Legacy prompt-derived auto-tagging is bypassed for enrolled image/video items. Insert/update triggers prevent stale clients from restoring legacy fields after activation. Other workspaces remain on the old behavior until explicitly enrolled. The owner expressly authorized replacement of prior manual tags for this transition.

## Queue and GPU

One in-process scheduler claims a durable SQLite row using version/lease ownership. A private pipe process holds a single pinned EVA02 ONNX CUDA session across sequential images, releasing it after five idle seconds. No CPU-only fallback. Shared visual admission prevents overlap with standalone tagger tests; helper switch locks cause the batch process to release its session. Pause/cancel invalidates leases before stopping the model, so late results cannot commit. Expired leases recover after process restart. No transaction spans inference. Per-item score vectors are compressed float32 blobs; the public search index contains only accepted tag associations.

Source preparation and inference are bounded; errors are sanitized codes, never payloads. Complete scores and owner media are never inspected by the agent. Service/deployment diagnostics use counts, status, timings and resource measurements only.

## Indexed storage and feed delivery

`visual_tag_terms` is the pinned public EVA02 vocabulary; `visual_asset_tags` is indexed by workspace/generation/tag/asset. Completed-state checks use an indexed correlated lookup. Gallery filters/count/pagination run in SQLite before fetching only the requested page (maximum100); no full-gallery snapshots or JSON tag parsing. Stable date+ID ordering supports existing page/position restoration. Numeric pages use SQL OFFSET, not an all-row application scan.

Feed sessions maintain bounded-cache ID-only manifests for stable seeded shuffle and forward/backward navigation. Media metadata is fetched only for a window and current visibility/tag predicates are rechecked before delivery. A session is a membership snapshot; refresh/new session includes newly added matches. TTL10min, at most8 cached manifests, soft500k cached-ID budget (a single larger gallery remains supported). Flow windows max64; standard carousel windows max101. Client standard-carousel history is trimmed around active slots (normally256 entries); cursor metadata permits backward refetch. Mixed Flow implementation can consume the same window contract without a separate tag query engine; Mobile currently exposes Classic Flow only.

After an atomic generation publish, SQLite planner statistics for the visual index are refreshed. Synthetic100k-item measurements are SQL count+page timings, not browser end-to-end latency.

## Deployment / rollback

Apply `prisma/migrations/20261214_visual_tag_index.sql` additively after a private SQLite backup. Install pinned taxonomy with `workers/eva02/install_taxonomy.py <database>`; no labels are printed. Deploy only after synthetic tests, GPU session proof and mobile browser checks. Start only the explicitly selected workspace. Keep one previous app build and retired SwinV2 artifacts for rollback. Shared `/home/engui/joytag-runtime/venv` is still required by EVA02.

UI **Restore old tags** disables indexing and restores the private pre-transition archive without removing images/videos or preview records. Existing visual generations remain private for diagnostics/rollback; restoring an old app build must also disable indexing and restore legacy fields if activation already occurred. Never overwrite the production DB with an old full backup after new user writes.
