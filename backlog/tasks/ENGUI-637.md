---
id: ENGUI-637
title: Keep mobile tag test action only in Gallery Details
status: In Progress
assignee: [OpenClaw]
created_date: '2026-12-12'
labels: [mobile, gallery, tagging]
---

Owner15332 requests removal of the per-tile Test tags link due to Gallery slowdown. Remove the link and its route-prefetch opportunity; keep dictionary navigation and Details recognition controls. Old standalone test URLs redirect to Details. No inference, storage, tag semantics, Desktop or MCP changes. Do not claim a measured performance improvement without a benchmark. Synthetic verification only under AGENTS.md.

## Release
Isolated build, relevant existing checks, guarded restart and one-rollback cleanup. Rollback by restoring the previous .next; no database migration required.
