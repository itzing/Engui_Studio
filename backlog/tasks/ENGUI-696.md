---
id: ENGUI-696
title: Baked selectable LTX-2.5 LoRAs on Desktop, Mobile and MCP
status: Done
assignee: ['OpenClaw']
created_date: '2026-12-30'
labels: ['ltx25', 'lora', 'mcp']
---

Owner16097 approved the assessed two-adapter solution. Preserve current production and prior image for rollback.

## Acceptance

- Both pinned adapters baked; SynthP alpha/rank conversion and all base targets verified.
- Desktop/Mobile I2V: none/either/both, separate weights, reusable job/draft settings; no WAN high/low mixup.
- MCP discovery, typed allowlist, frozen selected adapters/weights and protected dispatch.
- Request-scoped complete adapter set on both distilled stages, no carryover.
- Synthetic tests, bounded GPU checks, guarded release, scoped commit/push and one rollback retained.
- No owner prompt/media/tag inspection.
