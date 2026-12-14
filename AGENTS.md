# Engui Studio — Agent Working Rules

## Visual tagging: technical implementation only

Owner agreement: Telegram message 15310, 2026-12-12. These rules apply to development, testing, troubleshooting, and maintenance of the new visual tagging feature, including its future batch worker.

### Responsibility boundary

- The agent implements and verifies software mechanics only. The owner alone evaluates recognition quality, selects/tunes the real tag vocabulary, and accepts model results.
- Do not inspect production/source images, video covers or frames, videos, saved image/video prompts, the owner's real tag dictionary, or recognition outputs while doing this work. Do not fetch them through files, database queries, browser inspection/screenshots, API/MCP calls, logs, traces, or another agent.
- Do not ask the owner to send real recognition examples, media, prompts, or result screenshots for debugging. Use owner-supplied content-free feedback and technical error codes instead. If diagnosing a problem would require viewing protected data, stop that diagnostic path and ask the owner to check it locally.
- Source code, schemas, general recognition instructions, and synthetic test fixtures are permitted; they must not contain copied production content or real recognition results.

### Development and verification

- Use isolated disposable test data with artificial non-sensitive images/covers, neutral placeholder tags, and mocked or synthetic model responses. Do not seed tests from the production gallery or its snapshots.
- Verify request/response contracts, allowed-tag membership, workspace scoping, job state transitions, retries, cancellation, idempotency, persistence, and technical failures. Do not assess whether a production tag correctly describes an asset.
- For production diagnostics, inspect only allowlisted technical metadata such as opaque request IDs, status, timing, resource usage, and sanitized error codes. Do not dump whole rows, request/response bodies, model outputs, or exception payloads. Validate output structure inside the application without displaying output values to the agent.
- Keep media, prompts, real tag labels, and recognition results out of technical logs, traces, test artifacts, agent-visible tool responses, and development reports. User-facing results remain available to the owner in the application. Do not expose new recognition results to the agent through Gallery API/MCP by default.

### Agreed feature direction

- The owner defines a workspace-scoped allowed tag set; the model selects from it rather than inventing tags.
- Analyze an image directly; for video, use its cover. Saved image/video prompts can provide additional evidence. Preserve the distinction between visual evidence and prompt-only evidence; a cover is not evidence of motion throughout a video.
- The first stage is a Gallery `Test tags` action and an owner-visible preview. Store test results separately; do not overwrite existing tags or launch a whole-gallery pass.
- Only after the owner explicitly accepts recognition quality may a later stage add whole-gallery tagging. Preserve manual tags, track model/vocabulary/rule versions, and make the batch operation resumable and reversible.
- Explicitly agree desktop/mobile/MCP scope before implementation. This agreement records working rules; it does not itself launch implementation or a batch run.
- Owner15314 (2026-12-12) authorizes the first implementation step: the tag dictionary editor in Mobile only. Do not change Desktop or MCP. Owner15323 (2026-12-12) additionally authorizes the Mobile-only manual `Test tags` preview stage with the existing local vision model. Do not write asset tags or add whole-gallery processing before owner acceptance.

- Owner15332 (2026-12-12): expose `Test tags` only in Mobile Gallery Details, never on Gallery tiles.

### No mandatory hard isolation

The owner explicitly accepts a trust-based working boundary. Do not introduce a separate host, VM, a hardened container boundary, or a broad permissions redesign solely to guarantee that the agent can never access this data. Synthetic test environments, sanitized diagnostics, and deliberate avoidance of real content are still required. Do not claim that these working rules constitute a technical guarantee of access isolation.

- Owner15345 (2026-12-12): Mobile Details may select and compare current vision model plus the three reviewed candidates, with separate per-model preview results. Install/download and synthetic technical checks authorized. No whole-gallery tagging or automatic tag application.

- Owner request (2026-12-13): replace Qwen3.5 2B with JoyCaption Beta One 8B in Mobile Details comparison. Preserve the other three models, privacy boundary and preview-only behavior.

- Owner15409 (2026-12-13): add protected RunPod Qwen3-VL-32B Q8 for both general Text/Vision Helpers and Mobile Details comparison. Preserve independently selectable Local providers and every local model. No Desktop tagging UI or MCP extension, automatic paid fallback, bulk tagging, or viewing owner content. Synthetic English-only technical validation.

- Owner15477 (2026-12-14): retire Gemma E2B QAT, Qwen3.5 4B Heretic and JoyCaption 8B from comparison, local router and installed weights. Only Qwen3-VL 8B Caption (local) and Qwen3-VL 32B (RunPod) remain selectable for tagging. Historical retired previews stay stored but hidden. Do not reinstall retired candidates without a new explicit owner request. Existing privacy/scope rules remain.

- Owner15521 (2026-12-14): add private Ask model to Mobile Gallery Details and Mobile Job Details. Free-form English questions with one image/cover, Local/RunPod choice, durable background status and answers, cancellation. No automatic Gallery save, tag writes, Desktop or MCP additions. Existing technical-only/privacy rules apply to questions and answers too.

- Owner15537 (2026-12-14): standalone local JoyTag button in Mobile Gallery/Job Details. Show its own built-in tag scores only, with NO mapping to the workspace dictionary and NO asset tag writes. Do not inspect owner inputs/results. This does not re-enable JoyCaption or authorize Desktop/MCP/bulk changes.

- Owner follow-up to15537: JoyTag must use local GPU for speed, not CPU. Benchmark only synthetic inputs; do not silently fall back to CPU.

- Owner15556 (2026-12-14): replace Mobile VLM Test tags and Ask model with standalone GPU tagger selection/comparison (JoyTag + WD EVA02). No mapping into the workspace dictionary or asset tags. Retire dedicated VLM comparison/question routes and execution code; keep general Text/Vision Helpers and historical private records. Sequential GPU inference, durable per-model results, synthetic-only checks.

- Owner15561 (2026-12-14): replace standalone JoyTag with local GPU WD SwinV2 v3; retain EVA02 and multi-tagger comparison. JoyTag is no longer selectable/executable or shown in comparisons. Preserve historical private results; retain the shared CUDA environment needed by both WD models. Do not reinstall JoyTag without a new owner request.

- Owner15574 (2026-12-14), workspace follow-up Showdown: retain only WD EVA02; implement and activate indexed visual tags for all non-trashed Showdown Gallery images/videos (original image / video cover), replacing BOTH old manual and automatic tags after a complete shadow generation. Private archive supports rollback. Durable resident GPU queue, incremental enqueue, exact indexed search and reusable Mobile Flow/carousel feeds. Other workspaces unchanged until explicitly enabled. No Desktop/MCP feature extension or owner-content inspection. This supersedes the earlier preview-only/manual-tag-preservation limits for this authorized transition.

- Owner15621 (2026-12-14): explicitly authorizes the same accepted resident-GPU EVA02 whole-gallery transition in Default workspace. Images use originals, videos use covers; legacy manual/automatic associations are privately archived and replaced only on complete atomic activation. Automatic incremental tagging then stays enabled in Default. Showdown remains unchanged. Existing no-content-inspection boundary continues.
