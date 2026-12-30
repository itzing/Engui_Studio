---
id: ENGUI-695
title: Remember only the latest I2V Gallery picker state and selected position
status: Done
created_date: '2026-12-30 19:33'
labels: [desktop, mobile, i2v, gallery]
---

## Request

Owner16062 requests restoration of picker state and position at the last chosen image. Follow-up: keep only the latest state, NOT one position per tag query; every new search resets to the beginning.

## Implementation

- Browser-local, workspace-scoped storage of one submitted tag query and one successful selection anchor.
- Reuse existing focusAssetId API to locate the selected image after gallery insertions and current grid offset to restore Desktop/Mobile position.
- Explicit search/clear (even identical tags) forgets the anchor and resets to the first results.
- Missing anchor/storage, cancellation, stale requests and original metadata handling remain safe. No MCP changes or production content inspection.

## Acceptance

- [x] Synthetic unit/component tests cover saved state, reset, missing anchors and workspace boundaries.
- [x] Chromium/WebKit Desktop/Mobile restoration, reload, new search and insertion scenarios pass.
- [x] Build/lint/route checks; guarded deployment; deployed synthetic verification.
- [x] Scoped commit pushed; one latest rollback; temporary artifacts cleaned.
