> Retired by ENGUI-647 (owner15556, 2026-12-14). This is historical documentation; the dedicated Mobile panel, API and execution code have been removed. Use [standalone taggers](mobile-taggers.md). General Text/Vision Helpers remain available. Historical private records are preserved.

# Mobile tag preview — ENGUI-636

## Scope
Owner15323: next manual testing stage, Mobile only. Owner reviews all semantic quality; agent never inspects real content or vocabulary/results.

## Approach
Use the existing local vision model and workspace dictionary. A separate preview record per asset/model retains the latest explicitly requested test. Async execution lets the UI poll/reopen without a long HTTP connection. No gallery scanner or auto-tag writer is added.

Alternatives: a synchronous call is simpler but fragile on mobile disconnects; a full durable batch worker is premature before owner quality acceptance. Choose bounded single-item async tests, with interrupted work surfaced for explicit retry after restart rather than silently rerun.

Image uses original; video uses its saved cover only. Prompt evidence is evaluated separately, never presented as visual confirmation. `both` permits either evidence source, reported independently. Unknown/unclear stays explicit; no invented confidence percentages. Output is constrained to enabled dictionary IDs.

Results stay in a dedicated no-store endpoint, not Gallery/MCP payloads. Keep only the latest preview for each asset/model, with vocabulary/asset/model/rule versions and stale indication. No media or prompt copies in preview storage, no raw model outputs or exception bodies in logs.

## Rollback
Restore previous .next; additive preview table can remain unused. Keep migration backup separately. Never restore an old DB over current user data.

## Shipped behavior
Mobile Gallery: open an image/video’s Details and use Test tags there. Owner15332 removed the tile action to reduce Gallery overhead; old standalone test links redirect to Details. Opening the page never starts recognition automatically. Leaving the page does not cancel the test; reopening retrieves the latest preview. Test again replaces that preview, never Gallery tags. Cancellation is available during model startup as well as inference.

The local installed Vision Prompt Helper is reused; its existing mode controller switches off the text helper before vision to fit GPU memory. The initial adapter used only local port 8013, with no downloads or cloud calls. Later comparison stages added local models and the separately selectable encrypted RunPod provider described below.

Current technical limits: up to 100 enabled definitions, adaptive per-model token-budget batches, 8000 saved-prompt characters when prompt evidence is requested, static local PNG/JPEG/WebP up to 25 MiB/40 MP, downscaled to a maximum 768-pixel edge for inference. Input beyond limits produces a fixed error rather than silent truncation. One manual comparison at a time; 15-minute timeout per model. Video bytes are never opened; unavailable covers produce an explicit error. `both` permits either source, while the result keeps each evidence decision separate.

Tests use artificial shapes only. The owner evaluates actual recognition quality in the UI. Do not fetch production content or results during later troubleshooting; use sanitized codes and status/timing metadata.

Owner15336 / ENGUI-638: doubled the saved-prompt character ceiling to 8000. That change retained the local model context (4096 tokens) and then-current 300-token output budget; ENGUI-643 subsequently replaced the fixed output budget with adaptive sizing. Character and tokenizer limits are distinct. Combined video/source prompts include the two-newline separator. No silent truncation.


## Model comparison — ENGUI-639 (historical)
Owner15345 enables the current Qwen3-VL 8B Caption plus Gemma 4 E2B Heretic QAT, Qwen3.5 4B Heretic and Qwen3.5 2B Heretic in Mobile Details only.

Select one or several models, then Test tags / Compare selected. Selection and opening Details never start inference. One comparison executes sequentially; cancel stops current and queued work while completed results remain. A model failure is isolated, not converted to No. Retry uses an opaque idempotency key and does not duplicate jobs. Restarted work becomes Interrupted rather than auto-replayed.

The comparison uses identical in-memory asset/vocabulary snapshots and keeps independent image/cover and prompt verdicts. Latest saved results for unselected models remain. Results include model revision and shared input fingerprint; stale/mismatched snapshots disable difference filtering and request a new comparison. Missing, queued, failed, cancelled and unclear are distinct states. Matches from any model, All decisions and Differences only are available. No confidence score or automatic winner is inferred.

The existing 8013 helper endpoint is served by llama.cpp router with models-max=1, and its original model filename alias is preserved. Presets are deployed to /home/engui/.config/engui/tag-preview-models.ini. Existing text/vision mode coordination remains unchanged. Model setup time is recorded separately from total time; total minus setup is not labelled pure generation time. Runtime logs are disabled at the service output level; API errors remain sanitized.

Pinned artifact revisions, SHA-256 and paths are in ops/tag-preview-model-manifest.json. No downloaded model code is executed; only GGUF/projector weights. Retain the original helper unit for rollback. The new tag_model_previews table copies the previous preview once while leaving tag_previews unchanged for rollback. Its per-model unique index bounds retention; legacy results are marked stale until retested.

Compatibility: ops/tag-preview-runtime.json pins a separate CUDA sm_61 llama.cpp build with Qwen3.5 MTP-tensor support. The original llama.cpp installation is retained. Gemma uses full GPU layer offload and disables auto-fit to avoid graph-split limits on this host. Other profiles retain their tested GPU layer settings. Model weights and projector hashes are verified before installation.

## JoyCaption replacement — ENGUI-640
Owner request 2026-12-13 replaces Qwen3.5 2B with JoyCaption Beta One 8B. Choices at that release: Qwen3-VL 8B Caption, Gemma4 E2B Heretic QAT, Qwen3.5 4B Heretic, JoyCaption Beta One 8B. The default remains Qwen3-VL 8B Caption.
JoyCaption uses the pinned matching Q4 GGUF and F16 projector from concedo; the installed CUDA runtime is unchanged. The new stable key prevents old Qwen2B results being relabelled as JoyCaption. Retired model requests are rejected; historical rows are retained, not displayed as current-model results. Qwen2B weights remain only to support the one previous build/preset rollback.
No quality claims are made from synthetic protocol checks. The owner alone evaluates real recognition quality. The existing direct tag-definition classification contract and separate visual/prompt evidence remain unchanged.


## RunPod comparison — ENGUI-641
That release added RunPod Qwen3-VL 32B Q8. Local models remain available, with no automatic paid fallback. The same protected endpoint also serves independently selectable Text and Vision Helpers; see [Protected RunPod helper](runpod-helper.md).

## Saved comparison restoration — ENGUI-642
Owner15437: Mobile Details restores the latest persisted comparison (including local + RunPod) on entry. `Models to test` selects only the next explicit run; it never hides saved results. `Saved results` defaults to `Latest test` and can show `All saved models`. Old unrelated results no longer replace the latest comparison on re-entry. Checkbox edits survive status polling; workspace/asset changes restore the appropriate scoped test. Opening, selecting or filtering never submits inference.

The Mobile API accepts every currently advertised model (then five), using the same registry as the server. No schema migration, recognition change or new queue is introduced. Background tests still continue while navigating away, but process restarts mark unfinished comparisons interrupted rather than silently resubmitting paid work. Only the latest attempt per asset/model is retained, not an execution history.


## Adaptive execution — ENGUI-643
The legacy eight-tag/2300-character grouping is superseded by a shared local/cloud executor and per-model token budgets. Cloud previews now submit one encrypted RunPod job, with image and prompt passes performed separately inside that job. Local profiles use the identical executor against the local model router. Full inputs are retained; singleton overflow and invalid/truncated outputs fail explicitly. Preview storage, explicit-start-only UI and per-model latest results remain unchanged. Rule version is `tag-preview-v2-adaptive`; earlier results are retained and labelled outdated, not automatically regenerated.


## Retired candidates — ENGUI-644 (current availability)
Owner15477 removes Gemma E2B QAT, Qwen3.5 4B Heretic and JoyCaption 8B. Current choices are **Qwen3-VL 8B Caption (local)** and **RunPod Qwen3-VL 32B Q8** only. The local default and independent Local/RunPod helper selection are unchanged.
Removed profiles are no longer in the local router, adaptive executor allowlist or current installation manifest. Their unused weights/projectors are removed after live-reference checks; pinned download metadata remains in Git history for explicit future recovery, not automatic reinstall. No cloud worker rebuild is needed: the live protected handler always uses the unchanged cloud profile, never a caller-selected local profile.
The preview query excludes retired model keys before reading/parsing their results. Mobile also normalizes older responses to the active registry, so stale retired rows cannot restore a selection, appear under All saved models, or make the page look busy. Historical database rows are preserved, not reclassified or deleted. Existing tags and surviving model previews remain unchanged.
