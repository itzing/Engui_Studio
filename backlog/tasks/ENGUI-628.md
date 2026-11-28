---
id: ENGUI-628
title: Expose existing image and video upscale endpoint through MCP
status: Done
created_date: '2026-11-28'
labels: [mcp, upscale]
---

Owner15182 authorizes availability through MCP only.

## Acceptance
- Discover configured, owner-approved image/video upscale capabilities.
- Prepare an immutable plan from an owned Gallery image/video or completed Job output.
- Reuse durable start/status/cancel, receipts, source freshness, policy fences and encrypted transport.
- Support optional video frame interpolation; no invented scale/prompt/LoRA controls.
- Preserve existing upscale result behavior; original download and no duplicate paid submission.
- Document the agent workflow; isolated integration tests, production build and deployment with rollback.
- Leave UI and RunPod endpoint unchanged; do not rerun user jobs.

## Delivered
- Source `3eb9841`, MCP2.10.0, 41 tools. New `engui_prepare_upscale` infers image/video
  from owned Gallery/Job sources, supports video-only frame interpolation, and reuses
  immutable plans, receipts, start/status/cancel, dispatch fencing and encrypted transport.
- Sources are bounded, ownership/hash checked and videos locally probed without network
  protocols. Preparation never submits inference. Upscale results reuse the existing
  Upscale Gallery bucket with idempotent membership and Trash preservation, not Draft.
- MCP model discovery and guide document source selection, limits, endpoint-default scale,
  interpolation, download and client tool refresh. Ordinary generation schema/UI unchanged.
- 189 relevant assertions passed across eight suites/focused reruns, including20 new upscale
  tests, secure bytes and real RunPod payload formatting, image/video results, no duplicate
  submissions, policy, freshness, cancellation and unknown acceptance. Changed-source TS
  diagnostics zero; ESLint zero errors (existing warnings). Core discovery count updated
  to41; protected-workspace fixture now creates the immutable flag at insertion. Parallel
  core timeout avoided via isolated rerun. Unrelated supervisor suite still has12 failures
  due to missing workspace mocks, reproduced against committed pre-change HEAD.
- Production build `cLdfGICgKHhuGaVQrX0wN` installed with no active jobs/dispatch/uploads.
  Previous `-iHAF3RlNuqnfb-3YlQEG` and operator policy retained for rollback.
- Live authenticated MCP confirms upscale/video-upscale available, Krea2/MaskFlow retained,
  Z-Image still disabled, new tool/guide visible. Prepared real owned image and video plans
  with verified source hashes, no batches or paid jobs. Desktop/mobile HTTP200, unauth MCP401.
- RunPod endpoint unchanged. Live GPU inference/quality not tested in this task.
- Evidence: `/home/engui/engui-runs/engui-628-20261128`, especially regression-proof.json,
  upscale-final.log, core-final.log, discovery-final.log, supervisor-baseline.log,
  typecheck.log, build.log, deployment.json, restart-guard.json and live-check.json.
