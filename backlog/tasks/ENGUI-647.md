---
id: ENGUI-647
title: Local GPU EVA02 and standalone tagger comparison
status: In Progress
priority: high
---
Owner15556: add WD EVA02 alongside JoyTag, select one/multiple standalone taggers and compare built-in scores. Remove old Mobile Test tags and Ask model implementations. Preserve general Text/Vision Helpers, Desktop/MCP, manual tags/dictionary, stored historical records. No recognition quality evaluation or owner-data inspection.
Validation: pinned GPU artifacts, synthetic inference timing, isolated API/UI/privacy/cancellation/partial failure tests, mobile Chromium/WebKit, build and guarded deploy. One rollback.

Implementation complete. Reused private versioned result storage without a DB migration; legacy JoyTag preserved. 50 focused synthetic tests passed; Chromium/WebKit390/320 workflows passed. No source type regressions (three stale production-generated deleted-route stubs disappear in clean build). Pinned EVA02 GPU proof:10861 scores,3.25–3.33s full request,0.58–0.60s first inference. JoyTag1.39–1.53s. Build ready; guarded deployment pending.
