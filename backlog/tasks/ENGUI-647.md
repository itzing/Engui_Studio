---
id: ENGUI-647
title: Local GPU EVA02 and standalone tagger comparison
status: Done
priority: high
---
Owner15556: add WD EVA02 alongside JoyTag, select one/multiple standalone taggers and compare built-in scores. Remove old Mobile Test tags and Ask model implementations. Preserve general Text/Vision Helpers, Desktop/MCP, manual tags/dictionary, stored historical records. No recognition quality evaluation or owner-data inspection.
Validation: pinned GPU artifacts, synthetic inference timing, isolated API/UI/privacy/cancellation/partial failure tests, mobile Chromium/WebKit, build and guarded deploy. One rollback.

Implementation complete. Reused private versioned result storage without a DB migration; legacy JoyTag preserved. 50 focused synthetic tests passed; Chromium/WebKit390/320 workflows passed. No source type regressions (three stale production-generated deleted-route stubs disappear in clean build). Pinned EVA02 GPU proof:10861 scores,3.25–3.33s full request,0.58–0.60s first inference. JoyTag1.39–1.53s. Build/deployment complete.

Deployed source 6ec429410f8889814ba5092752b13873ece603c0; production build pwX3SrrjoXm1gaZFR4tNh. GPU graph profile confirms CUDA computation with zero heavy CPU operators. Health: Mobile/root200, unscoped private API400, retired endpoints404; served chunk matches build. No DB migration. Retained rollback /home/engui/engui-runs/engui-647-20261214/previous.next (51qmE0OcGNwex5drIE2qD). Temporary build/test artifacts and older rollback removed; 484.52 GiB free. No owner media/prompts/dictionary/results inspected.
