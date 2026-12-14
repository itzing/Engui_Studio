> Retired by ENGUI-647 (owner15556, 2026-12-14). This is historical documentation; the dedicated Mobile panel, API and execution code have been removed. Use [standalone taggers](mobile-taggers.md). General Text/Vision Helpers remain available. Historical private records are preserved.

# Mobile Ask model

Owner15521, ENGUI-645. Mobile Gallery Details and completed image/video Job Details only. Jobs with multiple outputs expose a selector; each output has independent saved state. No Gallery save is performed.

## Evidence and privacy
The request contains one owner question (1–4000 characters), one prepared image, and a short generic English instruction. No dictionary, generation prompt, previous chat or tag results are sent. Gallery uses the image original or saved video cover; jobs use the image output or first video frame, resolved server-side from the workspace-owned job. Video extraction is quiet and temporary files are removed in finally. Both paths use the same max-768 long-side, uncropped JPEG90 input as Test tags.

The local model is Qwen3-VL8B Caption; RunPod is the existing encrypted Qwen3-VL32B helper. Cloud uses one chat job, binding validation and terminal upload cleanup. No new cloud image required. No automatic provider fallback. Agent checks use synthetic data only; owner questions and answers are not logged or exposed through existing Gallery/Jobs/MCP responses.

## Persistence and control
Private `ask_model_runs` stores attempts with workspace/target/output identity, question, answer, model, source fingerprint and status. Dedicated scoped mobile API only. Latest attempt is shown; previous request identities remain durable for idempotent retries. Source deletion cascades private attempts. Browser navigation does not cancel a running request. Explicit Cancel wins over late completion. Server restart marks unfinished attempts Interrupted and cancels known cloud attempts; no automatic paid replay. Ask model and manual tag tests share admission to avoid overlapping model-switching work.

## Limits
One request at a time; max 15 minutes; 512 output tokens, truncated responses rejected rather than shown as complete. Local context is measured with its template/tokenizer and an image allowance. Answers are plain text rendered by React, not HTML. The saved question is displayed with its answer even if the input is being edited.

## Deployment
Additive SQLite table and indexes via `ops/ask-model-migration.sql`; preserve DB backup. Rollback is the previous .next build, leaving the unused additive table intact (no data-loss DB restore needed). Existing tag classification rules, Desktop and MCP remain unchanged.
