---
id: ENGUI-648
title: Replace JoyTag with local GPU WD SwinV2
status: Done
priority: high
---
Owner15561: add WD SwinV2 alongside EVA02 and retire JoyTag from standalone selection/execution/comparison. Preserve historical private results without inspecting them. GPU only, Mobile Gallery/Job Details only, no dictionary mapping/tag writes/Desktop/MCP changes.
Validate pinned public artifacts, synthetic GPU timing/profile, focused regressions, mobile Chromium/WebKit, isolated build and guarded deploy. Keep exactly one current rollback.

Implementation ready. 51 synthetic tests and Chromium/WebKit390/320 passed; no new type diagnostics; isolated build passed. SwinV2 pinned SHA256 verified, synthetic fresh-process2.31–2.40s total /0.35–0.39s inference; CUDA graph proof, no heavy CPU operators. Historical JoyTag hidden but not deleted; EVA02 from mixed previous runs remains available. Shared CUDA runtime preserved. Guarded deployment complete.

Deployed source 27c4039e29e2de1c075a52b007ea0f11f1f8c05c; production build A2bdeP-DpYQz4hi-66qzZ. Mobile/root200, private unscoped API400, retired endpoints404; served chunk verified. No DB/schema mutation. JoyTag adapter/weights removed from active paths, archived ONLY alongside sole rollback /home/engui/engui-runs/engui-648-20261214/previous.next (pwX3SrrjoXm1gaZFR4tNh). Shared CUDA runtime retained. Older rollback and disposable builds/test DB removed; 484.08GiB free. No owner media/prompts/dictionary/results inspected.
