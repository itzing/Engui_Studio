---
id: ENGUI-628
title: Expose existing image and video upscale endpoint through MCP
status: In Progress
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
