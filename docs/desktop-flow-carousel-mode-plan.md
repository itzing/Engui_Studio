# Desktop Flow Carousel Mode Plan

## Goal

Add a separate desktop-only Flow mode beside the existing Gallery Carousel. Flow uses the same gallery filters, but owns its queue ordering, layout rhythm, controls, and persisted settings.

## Classic Behavior

- Flow is a separate desktop mode, similar to how TikTok is a separate mobile mode.
- Flow uses the carousel filters, favorites filter, and gallery/search bucket filters.
- Flow excludes square and unknown-ratio assets from its queue.
- Flow supports two queue sources:
  - Order: current gallery/filter order.
  - Random: Flow-owned shuffle that reshuffles after a full queue pass.
- Flow queue blocks alternate:
  - `3 * portraitCycles` portrait items.
  - `4 * landscapeCycles` landscape items.
  - Repeat until the available assets are exhausted.
- If an orientation does not have enough items, use what exists. If it has none, skip that block.
- When the queue wraps, Order repeats the same queue and Random rebuilds a newly shuffled queue.
- Previous and next controls wrap around queue boundaries.

## Playback Rules

- Every item has a next slot according to the active orientation slot map.
- Portrait slots: left, center, right, then left again.
- Landscape slots: top-left, bottom-right, top-right, bottom-left, then top-left again.
- Videos are muted, autoplayed on Flow activation, and shown poster-first. The video loads over the poster with no loader.
- The Next slot setting controls queue activation speed for all Flow media. The slider range is 3 to 10 seconds.
- Auto-advance starts the next queue item on the configured Next slot timer, independent of video duration. When a visible Flow video ends, it restarts locally without advancing the queue.
- Pause stops queue processing only. Already mounted videos keep playing.
- Manual previous/next follows the slot map too: next advances to the next slot and previous moves to the previous slot. If that item has a different orientation, Flow switches layout immediately and starts it in the first slot of the new layout.

## Layout

- Portrait layout uses three equal-width slots across the screen:
  - Left, center, and right each take one third of the viewport width.
  - Slots do not overlap.
  - Portrait media is centered and contained inside each slot so the full height can play without covering neighboring slots.
- Landscape layout uses four slots without overlap, arranged from the center.
  - Keep media as visible as practical by width.
  - Vertical crop is allowed so the screen stays filled.
- Flow settings slide in and out from a right-edge hover target and can also be toggled from the top controls.

## Persistence

Persist settings in the existing workspace-scoped carousel settings payload. Store Flow-specific settings in a profile-ready structure:

```ts
flow: {
  activeProfileId: 'default',
  profiles: {
    default: {
      id: 'default',
      name: 'Default',
      orderMode: 'order' | 'random',
      layoutMode: 'classic' | 'mixed',
      portraitCycles: number,
      landscapeCycles: number,
      slotActivationSeconds: number
    }
  }
}
```

Profiles are not part of this implementation, but the data model should make adding them later straightforward.

## Validation

- Add focused helper tests for Flow queue construction, square/unknown filtering, block alternation, and random rebuild behavior.
- Add settings normalization tests for the profile-ready Flow settings payload.
- Add component coverage for Flow controls and persisted settings if practical.
- Run focused Vitest, targeted ESLint, `git diff --check`, Prisma validation, production build, service restart, and smoke checks.

## Rollback

Revert the implementation commit, run `npm run build`, and restart `engui-studio.service`.


## Mixed Layout (ENGUI-626)

Desktop Flow Settings now includes **Classic / Mixed**. Missing or invalid stored
layout values fall back to Classic. Mobile explicitly opts out of Mixed without
overwriting the desktop preference. No MCP, API, database or endpoint changes.

Mixed keeps a fixed 2x2 outer grid in the Classic landscape cell order. Each cell
independently chooses portrait or landscape at the start and after its block ends:

- Landscape: one item fills the cell and stays for `4 * Next slot` before each
  replacement. A block is `landscapeCycles` such activations.
- Portrait: at every block start (including a repeated portrait format), fill all
  three equal-width contained slots immediately. Hold the trio for `4 * Next slot`,
  then replace one slot per `Next slot`, starting left, then center, then right.
  The initial fill does not consume the configured `3 * portraitCycles` replacements.
  After those replacements, the next event starts a newly randomized block.
- Cells own their remaining hold interval, orientation, cycle count and slot cursor.
  A shared scheduler wakes for the earliest cell deadline and only changes due
  cells. A portrait rotation does not shorten a neighboring landscape hold.
  Switching/restarting a block clears only that cell, never its neighbors.
- Format selection is random even in Order mode. Order/Random controls the item
  pools separately. Pools are shared across cells, use the existing filtered feed,
  exclude square/unknown items, and avoid visible duplicates whenever possible.
  If an orientation is absent, use the other; short pools reuse available items.
- Pause stops rotation, not playback. Ended videos replay in place. Replaced video
  sources are released. Resizing preserves media instances and recalculates cell bounds.
- Manual Next bypasses the remaining wait and advances each cell once. Previous restores the previous whole-grid
  snapshot, including prior random choices; Next replays forward history before
  drawing new choices. History is bounded to 40 snapshots and cleared on feed reload.
- Portraits retain full height with contain; landscapes use cover, as in Classic.

Owner performs manual visual/performance verification, including up to 12 videos.
Automated coverage verifies cell cycles, independent switches, de-duplication,
short pools, geometry, persistence, navigation, pause/timer, source release and
mobile opt-out alongside the existing Classic/TikTok/feed regression suites.


### Timing refinement (ENGUI-627)

Owner15178 accepted the layout and requested longer landscape dwell plus complete
portrait groups at cycle start. With Next slot = 5s, landscapes change every 20s.
A portrait block shows all three at t=0, replaces left at t=20s, center at t=25s,
right at t=30s, and (for one Portrait cycle) starts its next randomized block at
t=35s. Classic timings remain unchanged.
