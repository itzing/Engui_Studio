---
id: ENGUI-626
title: Add desktop Mixed Carousel Flow with four independent cells
status: In Progress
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
