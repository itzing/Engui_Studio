---
id: ENGUI-626
title: Add desktop Mixed Carousel Flow with four independent cells
status: Done
created_date: '2026-11-28'
labels: [gallery, carousel, desktop]
---

Owner15175 approved implementation following the Mixed Flow feasibility proposal.

## Acceptance
- Add persisted Classic / Mixed Flow layout selector; existing preferences default to Classic.
- Mixed uses a 2x2 grid. Each cell randomly chooses one landscape or three portrait slots.
- Each cell advances at Next slot cadence, rerolling orientation after its own configured cycles (3*N portrait activations, N landscape activations).
- Share the filtered feed and avoid visible duplicates when the orientation pool permits; gracefully handle shortages.
- Preserve unaffected slots, video replay/release, pause, next/previous and resize behavior.
- Keep mobile and MCP unchanged; user performs manual visual testing.
- Run focused automated checks and isolated production build, deploy with rollback, commit/push.

## Delivered
- Feature commit `29637e3`: desktop Classic/Mixed selector, four cell-local rotation states,
  shared orientation pools, bounded previous/next snapshots, duplicate avoidance, resize
  preservation and release of replaced video sources. Mobile opts out; MCP is unchanged.
- 78 focused tests passed across seven suites, including Classic/TikTok/mobile/feed regression.
  Final Mixed component recheck: 3/3 after reset-serial hardening. Changed-source TypeScript
  diagnostics: zero. Targeted ESLint: zero errors (existing warnings plus test fixture any types).
- Initial check failures were test fixtures: missing workspace ownership stub in existing
  API tests and a ResizeObserver test callback overwritten by slider observers. Fixed fixtures;
  no production authorization or API changes.
- Isolated production build `rrd0lU62isBgPgR-118vZ` deployed; previous
  `46NB263RkXiVjoF_lkSDp` retained under the run directory's `previous.next`.
- Live desktop/mobile routes returned 200; unauthenticated MCP remains 401; served Mixed
  Flow JS chunk matches the built artifact byte-for-byte. Supervisor startup confirmed.
- Two WAN jobs were already durably queued on RunPod. Verified supervisor restart recovery,
  no local dispatch/finalization/upload activity at restart, and unchanged saved RunPod IDs
  afterward. No generation was cancelled or resubmitted.
- Evidence: `/home/engui/engui-runs/engui-626-20261128` (checks2.log, typecheck.log,
  final-component-check.log, build.log, deployment.json, restart-guard.json, live-check.json).
- Owner explicitly requested manual visual/performance verification and completion reply
  “Готово, проверяй.” No manual browser acceptance is claimed.
