---
id: ENGUI-639
title: Mobile Details vision model selector and tag comparison
status: Done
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

## Delivered 2026-12-12
- Source eaba0eb; production build kRiq-t8oGnhsBq21Rqetk. Mobile Details only, four selectable models with per-tag Image/Cover and Prompt comparison and differences filtering. No Gallery tag writes, bulk scan, Desktop or MCP feature changes.
- 57 synthetic API/provider/media/UI tests passed; Chromium and WebKit mobile workflows passed. Changed-file TypeScript diagnostics are clean; whole-project typecheck still reports unrelated existing errors. Production build and lint passed.
- All four installed models passed actual synthetic 768px image, eight-tag schema and 8000-character prompt checks on pinned CUDA runtime 767a4df74d7c. One resident model verified. No semantic quality evaluation or real owner inputs/results inspected.
- Separate compatible runtime preserves original binary. Gemma full GPU / fit off avoids graph-split failure; newer Qwen3.5 loader handles the extra MTP block without altering model weights.
- Backup: /home/engui/engui-db-backups/database.before-tag-model-comparison-20261212.db. Additive table migrated, legacy table retained. Model catalog and served client hash verified live; root/Gallery/Details return 200.
- Exactly one rollback: /home/engui/engui-runs/engui-639-20261212/previous.next (GIZzXhewDhIXYTmD97S2P). Restore original vision unit from vision-unit.previous if rolling back the runtime. Never restore an old DB over current data.
- Temporary app/runtime builds and previous older rollback removed after reference checks. Installed weights/runtime retained; 484.59 GiB free. Audit: /home/engui/engui-runs/engui-639-20261212.
