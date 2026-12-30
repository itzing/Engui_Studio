---
id: ENGUI-697
title: Preserve decimal LTX LoRA weights while typing
status: Done
assignee: ['OpenClaw']
created_date: '2026-12-30'
labels: ['ltx25', 'lora', 'bug']
---

Owner16133 reports decimal weight input; follow-up confirms typing a dot clears the field.

## Acceptance

- Desktop/Mobile LTX slots preserve raw text including an intermediate decimal separator/minus.
- Both dot and comma decimals become the intended numeric weight on submission; no fallback to 6 or lost sign.
- Empty, incomplete, malformed and out-of-range selected weights cannot submit. Draft persistence preserves decimals.
- MCP numeric contract and RunPod image/configuration unchanged. Synthetic browser and parser checks only.
- Preserve unrelated production changes, keep the previous working build, scoped commit/push and artifact cleanup.
