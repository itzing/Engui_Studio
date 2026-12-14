---
id: ENGUI-649
title: Indexed EVA02 gallery tagging and reusable mobile feeds
status: In Progress
priority: high
---
Owner15574 authorizes the audited design and EVA02 only. Mobile UI, no Desktop/MCP feature extension or private raw-score exposure. Replace old manual and automatic Gallery tags via shadow generation, retain rollback archive, disable legacy prompt enrichment for enrolled workspaces. Durable per-item queue, resident local GPU model, retry/pause/resume/cancel, automatic new asset/cover processing. Images from original, video from cover. Indexed exact all/any/excluded tag search and reusable feed conditions with bounded metadata windows. Synthetic-only development checks. Actual inference may run without agent viewing source/results. Owner explicitly selected Showdown. Initial eligible count:1236 images +2 videos. Threshold0.5296; other workspaces unchanged.

Implementation ready for guarded deployment. 33 isolated synthetic tests passed (queue, shadow/atomic activation, rollback, new items, source changes, failures, negative-filter pending exclusion, scoped saved feeds, bounded Flow windows, legacy enrichment handoff and retired models). Chromium/WebKit mobile workflows passed. CUDA resident proof:12 inputs/one process, first2742ms, warm median409ms. Synthetic100k index count+page:require36ms,any68ms,exclude192ms medians (SQL only). Build/lint clean of errors; no new TypeScript diagnostics against70 existing baseline diagnostics. Additive migration and private DB backup; SwinV2 retained only for current rollback. Actual batch not yet started.
