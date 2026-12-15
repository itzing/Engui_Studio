# ENGUI-657 — Persistent Mobile Gallery tag filters

Status: Done
Owner request: Telegram 15656, 2026-12-15.

## Scope
- Persist the applied tag query per workspace across Details navigation, remounts and reloads, with no expiry.
- Preserve the existing saved-feed filter options; prevent preference hydration from overwriting another workspace.
- Add explicit manual tag-filter clearing, including synchronized search draft and advanced filter chips; never delete saved feed definitions.
- Mobile Gallery only. No Desktop/MCP behavior expansion, backend/schema changes, retagging or owner content inspection.

## Verification
Synthetic navigation/remount, refresh, workspace isolation, saved feed, clear and storage-failure checks. Existing gallery/position/search regressions, lint, type baseline, production build and Chromium/WebKit mobile interaction checks.

## Rollback
Restore the single prior production build and revert this change if needed; no data migration.

## Implementation and validation
Mobile applied tag query and trash view now persist in per-workspace browser storage with no expiry. Workspace-scoped hydration gates prevent saving or requesting the previous workspace's filters. Blocked storage retains in-memory functionality. Existing bucket/media/favorites preferences remain intact; Desktop tag query remains temporary. Details snapshots are not written with another workspace's assets.

Clear search (X) clears both draft and applied query. Clear tag filters removes Require/Any/Exclude chips, candidate and applied search while preserving media filters and saved feed definitions. Saved feed selector derives the current match from query/options, including after reload.

55 synthetic regression tests passed; the 7 new persistence tests were rechecked after a test-only matcher typing correction. Targeted ESLint: no errors (existing warnings). TypeScript: baseline 69 normalized diagnostics, no new diagnostics. Production build passes. Chromium and WebKit verify real Details/Back navigation, reload before the first filtered request, saved feed restore/clear and retained autocomplete/touch/keyboard behavior on mocked synthetic data.

Deployed 2026-12-15T10:32:40.246313+00:00; build oND6_MmcEYEID_wjDrJMB, source c776fb09747ea1b0c3d67e3b7b268048b9befea5. Gallery, indexing, carousel and root health checks all HTTP200. No database changes. Previous deployment retained for rollback; temporary isolated preview is stopped.
