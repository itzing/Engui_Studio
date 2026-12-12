---
id: ENGUI-637
title: Keep mobile tag test action only in Gallery Details
status: Done
assignee: [OpenClaw]
created_date: '2026-12-12'
labels: [mobile, gallery, tagging]
---

Owner15332 requests removal of the per-tile Test tags link due to Gallery slowdown. Remove the link and its route-prefetch opportunity; keep dictionary navigation and Details recognition controls. Old standalone test URLs redirect to Details. No inference, storage, tag semantics, Desktop or MCP changes. Do not claim a measured performance improvement without a benchmark. Synthetic verification only under AGENTS.md.

## Release
Isolated build, relevant existing checks, guarded restart and one-rollback cleanup. Rollback by restoring the previous .next; no database migration required.


## Verification and delivery
- Source f7717f4 pushed; build s0rx48OVR53VB0PgBOgSv deployed. No DB migration, inference/backend or Desktop/MCP changes.
- 8 existing mobile tests passed; scoped lint has zero errors and three existing warnings.
- Synthetic Chromium/WebKit checks confirm no per-tile Test tags action or Gallery preview requests, dictionary entry preserved, Details action available, old URLs redirect correctly, and no automatic recognition. No production content or results read.
- Service active; Gallery/Details/root HTTP 200; live Gallery client bundle bytes match the candidate.
- Synthetic preview stopped and disposable artifacts/old rollback removed. Only rollback lkL1qZYTmigpFe18iLyWU remains at engui-637-20261212/previous.next; 493.78 GiB free.
- Reported Gallery slowdown was not independently benchmarked. Removed the requested tile link and its route-prefetch opportunity without claiming all latency causes resolved.
