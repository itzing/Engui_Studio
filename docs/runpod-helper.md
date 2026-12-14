# Protected RunPod helper (ENGUI-641 / ENGUI-643)

Qwen3-VL-32B Instruct Abliterated Q8 plus F16 projector is one multimodal endpoint for Text Helper, Vision Helper and Mobile Details manual tag comparison. English-only synthetic technical validation; the owner alone judges recognition quality.

## Use
In Settings, choose Local or RunPod separately for Text Helper and Vision Prompt Helper and save. Local URLs, model names and keys are retained. The Qwen3 helper endpoint is shared; testing connectivity calls health only, not inference. No automatic fallback or automatic paid resubmission. Existing local defaults are preserved.
In Mobile Gallery Details, select `RunPod · Qwen3 VL 32B Q8` alone or alongside local models, then Test/Compare. These are separate previews, not asset tags. RunPod is billed for worker-active time, including startup; min workers is zero, max one, idle timeout five seconds.

## Worker
`workers/runpod-helper/weights.lock.json` pins revision, sizes and SHA-256 for both model and projector. Docker pins CUDA bases and llama.cpp commit, compiles A100 sm80, and embeds all weights. Startup needs no model download and no persistent volume. One worker, context 16384, parallel one; both text-only and image requests use the same loaded model. Public image contains no credentials.

Reuse generative AES-GCM v1 envelopes, random per-object keys, authenticated job/model/attempt/direction/role binding. Images are encrypted before S3 upload; instructions, dictionary, prompts and replies remain encrypted in RunPod payloads. Runtime decrypts only in memory. No plaintext fallback, request/result logging or external image fetch. S3/master credentials are provisioned server-side, never in the browser or image.

## Durable attempts
`helper_runs` is operational, workspace-owned, and excludes plaintext requests/results. A request identity can dispatch at most once; ambiguous acceptance remains `submission_unknown` until provider TTL expires, never automatically resubmitted. Known remote IDs are reconciled after app restart; cancellation acknowledgement is not proof of terminal cleanup. Encrypted image cleanup follows confirmed terminal status, or TTL plus safety margin if acceptance is unknown. The response ciphertext expires after 24 hours; request identity remains for deduplication. No content/labels/prompts/results are permitted in technical diagnostics.

The mobile comparison is preview-only and sequential. Restarted mobile comparisons are explicitly interrupted and remote attempts cancelled; the durable supervisor drains them without duplicate jobs. Local model loading is not invoked for cloud tests. Desktop tagging UI and MCP are unchanged.

## Deployment
Publish immutable image using `.github/workflows/helper-image.yml`; `scripts/runpod-helper-admin.ts create <repository@sha256>` creates only the named dedicated endpoint with min0/max1 and existing server-side encrypted transport settings. `status` prints allowlisted operational metadata only. `configure` installs its endpoint ID without changing helper providers. Apply additive `prisma/migrations/20261213_runpod_helpers.sql` before the new application starts. Keep one previous `.next` rollback; the extra table is backward-compatible. Never dump settings, endpoint environment, job bodies, worker logs or real gallery data to diagnose.


## Adaptive tag jobs — ENGUI-643
`tag_test_v2` is a distinct encrypted operation, not a series of chat submissions. One asset/model preview sends one durable RunPod job, uploads its encrypted image once, and receives one encrypted combined decision object. General text/vision chat remains backward compatible. The worker runs `tag_test.py`, the same executor invoked through private stdin/stdout pipes by the local adapter; no owner payloads appear in arguments, files or technical logs.

Model profiles in `tag_profiles.json` cap context at local4096/cloud16384 and at the live server's `/props` value. The executor uses `/apply-template` and the selected model's `/tokenize` endpoint for text budgeting, plus a conservative2048-token image reserve (for the existing768px preprocessing),128-token safety reserve and a tokenized bounded JSON-output budget. These reserves are not claimed to be an exact vision-token measurement. A known context rejection can split a batch internally; a singleton that cannot fit fails explicitly. No silent prompt truncation or arbitrary eight-tag cap.

Visual and prompt evidence are separate internal passes; source restrictions and missing prompts are preserved. All batches must validate before a successful combined result is returned. Unfinished/error cases never become negative decisions. Limits remain100 enabled definitions and8000 saved-prompt characters; the selected model may impose a tighter token budget. Vocabulary/raw answers remain private. Rule revision marks earlier previews outdated; no automatic rerun.

Worker update reuses the immutable original baked model/runtime layers via `Dockerfile.update`; no startup downloads or new network volumes. Deploy worker first, verify ordinary chat and a synthetic multi-pass encrypted tag job, then deploy Engui. Roll back Engui before restoring the old worker if needed. No whole-gallery processing or Desktop/MCP expansion.

`runpod-helper-admin.ts update <repository@sha256>` changes only the existing named endpoint image after active-work checks. Preserve its previous-image receipt and deploy worker before app; ENGUI-643 requires no database migration.
