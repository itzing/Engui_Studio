---
id: ENGUI-639
title: Mobile Details vision model selector and tag comparison
status: In Progress
assignee: [OpenClaw]
created_date: '2026-12-12'
labels: [mobile, tagging, vision]
---

Owner15345 authorizes installing all three vision candidates and comparing them with the current model in Mobile Gallery Details. Technical testing only under AGENTS.md; never inspect owner content, dictionary or decisions. No auto-apply or Gallery batch worker, Desktop/MCP UI changes.

## Plan
- Pin and verify the three GGUF/F16-projector pairs. Keep the existing current model. Reuse llama.cpp router with models-max=1; keep current model alias and 8013 interface compatible with existing helper calls. No new model setting in Desktop or MCP.
- Persist latest result per asset/model; additive migration preserves the previous result. Record model/rule/input/vocabulary revisions, comparison batch, elapsed/load time. Explicit per-model and selected-model comparison runs are sequential, workspace-scoped, cancellable and idempotent.
- Details model selection, Run selected / Compare selected, per-model status cards and tag comparison with image/prompt evidence, differences-only filter. Clearly flag stale or incompatible inputs; unavailable/failed/untested is never No. No automatic inference on view or selection.
- Synthetic API, protocol and mobile browser checks; actual synthetic model loading and structured visual/text outputs, no quality scoring.
- Isolated build, DB backup/additive migration, guarded service update, verified health and one-rollback cleanup. Rollback restores previous build and original vision unit; additive comparison table retained without restoring an old database.

## Design choices
A shared model router preserves the old helper API and limits resident models to one, unlike launching four permanent GPU servers. Per-model latest rows bound retention; a common batch/input fingerprint supports comparison without copying prompts or images. Owner remains the sole quality evaluator.
