---
id: ENGUI-699
title: Recover Flow video autoplay after manual navigation
status: Done
priority: high
---

Owner16170 reports Mixed Mobile videos stall after two or three swipes until tap.
Scope: shared Flow video playback, Mobile and Desktop regression checks; MCP and RunPod unchanged. Synthetic fixtures only. Preserve global sound preference, pause/rotation semantics and resource teardown.

Acceptance: new slots and interrupted videos resume without an extra tap; audible-autoplay restrictions do not leave a frozen preview; bounded retries; background/unmount stops playback; no source reload/seek loops.

Validation: three baseline autoplay regressions fail before the change, then pass. 130 focused tests and 23 clean-HEAD task-only tests pass; production build and ESLint pass (existing warnings only). Six Chromium/WebKit phone/tablet/Desktop scenarios passed in preview and production: 20 next + 4 previous transitions per case, real moving synthetic videos, injected audible-autoplay rejection, interrupted-playback recovery, phone rotation and media teardown. No owner media or provider changes.
