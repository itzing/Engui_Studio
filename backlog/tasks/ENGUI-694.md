---
id: ENGUI-694
title: Add Gallery tag autocomplete to the I2V reference picker
status: Done
created_date: '2026-12-30 19:01'
labels: [desktop, mobile, i2v, gallery]
---

## Request

Owner16051 requests Gallery-style tag suggestions in the image-to-video Gallery picker. Shared Desktop/Mobile form; tags-only search per owner follow-up; preserve original reference/provenance handling. MCP APIs unchanged. Do not inspect real prompts, media or tags.

## Implementation

- Reuse Gallery tag autocomplete and indexed search, restricted to non-trashed images in the active workspace.
- Tags-only search; retain pagination and original file selection.
- Hydrate only the selected indexed image to preserve source prompt/model/seed metadata; preserve randomizeSeed in asset details.
- Fence stale query responses and reset picker scroll when filters change.

## Acceptance

- [x] Synthetic tests cover autocomplete, filtering, absence of Text mode, metadata and stale responses.
- [x] Desktop/Mobile Chromium/WebKit scenarios pass without production content or paid generation.
- [x] Build/route checks pass; guarded deployment preserves prior changes and MCP50 setting.
- [x] Scoped commit pushed; one latest rollback retained; temporary artifacts cleaned.


Owner follow-up: remove Text mode; only tag search with suggestions.
