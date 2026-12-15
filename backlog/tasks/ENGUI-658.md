# ENGUI-658 — Restore filtered Mobile Gallery after Details

Status: Done
Owner request: Telegram 15664, 2026-12-15.

## Scope
Return to the last actually viewed item, including with persistent tag filters and saved feeds. Resolve stable ID to its current index, preserve explicit bookmarks, isolate workspaces, and start new filter searches from their beginning. Remember navigation to adjacent Details items. No Desktop/MCP expansion or backend changes.

## Verification
Synthetic filtered remount, current-index restoration, query change, missing anchor, workspace isolation, Details navigation and storage failure. Existing filtering/bookmark regressions, type baseline, lint, isolated production build and Chromium/WebKit round trip beyond the first page.

## Rollback
Single previous production build; no data migration or tag processing.

## Implementation and validation
Mobile initial/return hydration restores the remembered stable item ID within the saved filter set. The API resolves its current index, so newer insertions do not move the return target. Same-filter retries remain restorable; new searches, media changes and clearing start at the beginning. Explicit bookmarks remain independent. Workspace transitions cannot overwrite the new workspace's remembered item with the previous selection.
Details records only its successfully loaded current asset, including Next/Previous navigation; stale route data is ignored and unavailable storage cannot break navigation.
67 synthetic regressions passed, including 8 new return/Details checks. The existing Details fixture was isolated from unrelated tag-status providers. Chromium and WebKit verify a filtered page-five round trip, insertions while away, adjacent Details navigation, browser Back, reload, missing anchor fallback and Clear at the top. Production build passes; ESLint has no errors (existing warnings); TypeScript matches 69 normalized baseline diagnostics with no new issues. No owner media, tags, prompts or results inspected.

Deployed 2026-12-15T10:46:58.389245+00:00; build 0DNS5BfHbIBwz-l-YCkA4, source eee07aa62a4b6aa0c2d8e76cb1a4c065bf0372a0. Gallery, indexing, carousel and root health checks all HTTP200. No database changes. Previous deployment retained for rollback; temporary isolated preview is stopped.
