---
id: ENGUI-627
title: Slow Mixed landscape rotation and show complete portrait groups immediately
status: Done
created_date: '2026-11-28'
labels: [gallery, carousel, desktop]
---

Owner15178 accepted Mixed layout and requested adjusted timing.

## Acceptance
- Every Mixed landscape item stays visible for four times Next slot before replacement.
- At each portrait block start, display all three items immediately and hold the group for four times Next slot.
- Then replace one portrait at the normal interval, starting left, then center, then right.
- Initial portrait fill does not consume the rotation budget: even one Portrait cycle performs its three replacements after the hold.
- Keep cell timing independent, preserve neighboring media, filters, deduplication, navigation and pause.
- Classic/mobile/MCP unchanged. Verify focused regressions and deploy with rollback; owner does visual acceptance.

## Delivered
- Feature `0fb6f23` pushed. Each cell has its own remaining hold interval; the shared
  timer schedules the earliest deadline. Landscape items always hold 4x; each portrait
  block immediately fills three slots, holds 4x, then replaces left-center-right at 1x.
  Initial fill does not consume configured portrait replacement cycles. Manual Next
  bypasses holds; Previous retains the complete timed state in its snapshot.
- 80 tests passed across seven suites; changed-source TypeScript diagnostics: zero;
  targeted ESLint: zero errors. Initial fake-clock test jumped over React effect commits;
  corrected it to flush each due event, with no production-code workaround.
- Isolated production build `-iHAF3RlNuqnfb-3YlQEG` installed. Previous build
  `rrd0lU62isBgPgR-118vZ` retained at the run directory's `previous.next`.
- Restart guard clear (no active jobs/dispatch/uploads/activities). Desktop/mobile HTTP200,
  unauthenticated MCP401; updated Mixed timing bundle verified byte-for-byte over HTTP.
- Evidence: `/home/engui/engui-runs/engui-627-20261128` (checks2.log, typecheck.log,
  build.log, deployment.json, restart-guard.json, live-check.json).
- Owner performs manual visual acceptance; final notice requested “Готово, проверяй.”
