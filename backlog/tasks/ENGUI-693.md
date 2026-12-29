---
id: ENGUI-693
title: Raise configured MCP workspace active-batch capacity to 50
status: Done
created_date: '2026-12-29 15:06'
labels: [mcp, operations]
---

## Request

Owner16039 authorizes 50 active MCP batches per workspace. Preserve other limits, dispatch lanes, workspace isolation and idempotency. Do not inspect production prompts or media.

## Implementation

- Raise the bounded ENGUI_MCP_MAX_BATCHES override ceiling from 10 to 50; retain the general default of 2.
- Install the reviewed systemd drop-in setting this deployment to 50.
- Keep MCP guidance and operator documentation aligned.

## Acceptance

- [x] Synthetic SDK integration accepts 50 batches, rejects the 51st, retains replay, isolates workspaces and releases a terminal slot without provider calls.
- [x] Existing MCP integration and route-manifest checks pass; production build succeeds.
- [x] Live read-only MCP get_context reports activeBatches=50 after guarded deployment.
- [x] Scoped commit pushed; one latest rollback retained and temporary builds cleaned.
