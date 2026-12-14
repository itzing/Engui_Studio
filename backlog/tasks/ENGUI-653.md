---
id: ENGUI-653
title: Dataset-aware contextual tag suggestions
status: Done
priority: medium
---
Owner15614: main Gallery autocomplete must suggest only tags present in the dataset, taking already-entered tags into account.
Use current workspace/active index/completed items and Gallery bucket/media/favorites/trash filters. Apply completed draft tokens as AND, exclude the token being edited and already-used tags. Query indexed relationships with EXISTS, not gallery hydration, global taxonomy-only results or a memory scan. Preserve debounce/stale-response protection and opaque dropdown. Synthetic-only checks; no real media/tags/results opened. Desktop/MCP unchanged. Full build/push/guarded deploy, one rollback.

Implementation:prefix range plus indexed EXISTS join against active-generation completed associations and shared searchSpec. Current draft excluding the edited token supplies query context; already-used tags omitted. Current media/bucket/favorites/trash options included in lookup key and request so stale results cannot cross filter changes.

Validation:synthetic tests cover dataset membership, multi-tag AND, empty intersections, exclusion/any operators, current filters, missing/disabled index, completed-only status, cross-workspace and unpublished generation isolation, bounded results and a 1001-item synthetic benchmark. Chromium/WebKit confirm draft-context parameters, dataset-only suggestions, filter changes and preserved touch/keyboard/opaque dropdown behavior. Build/lint pass;69 existing type diagnostics, none new. Ready for guarded deployment with no migration.

Deployed 2026-12-14T19:50:54.727031+00:00; build KtAgbOEwK5P00kjkl1WLi, source 0ec388565010ad9ad97b71436f8a04f28d834901. Gallery, indexing, carousel and root health checks all HTTP200. No database changes. Previous deployment retained for rollback; temporary isolated preview is stopped.
