---
id: ENGUI-654
title: Launch EVA02 gallery indexing in Default workspace
status: Done
priority: medium
---
Owner15621 explicitly requests the accepted EVA02 run in Default after Showdown acceptance.
Operational task, no application changes or restart required. Images use original, videos use cover, resident CUDA model, threshold0.5296, current durable queue/shadow generation/atomic cutover/legacy archive. No media/prompts/tags/results inspected. Eligible preflight12912:6921 images and5991 videos, no missing covers.
Acceptance for launch: submit once via scoped API, verify completed count grows, persist aggregate-only monitor, deliver completion/failure to owner. Monitor receipt directory:/home/engui/engui-runs/engui-654-20261214. The whole batch remains in progress until batch-complete.json confirms activation.

Launch verified: generation 80b41191-c90f-4896-acd7-a907889680fc is building; 49 completed at verification, no failures. Resident GPU inference active. Default has no active generation yet; Showdown remains active and unchanged. All12912 preflight assets have a legacy archive. Detached aggregate monitor PID4066179 polls every10s and sends a single completion/error notice to the requesting owner. See launch-verified.json, batch-status.json, batch-complete.json/batch-monitor-error.json and notification-receipt.json in the run directory. Operational launch acceptance is complete; processing remains IN PROGRESS until batch-complete.json. No app changes, build or restart.
