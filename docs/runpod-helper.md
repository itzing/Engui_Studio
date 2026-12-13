# Protected RunPod helper (ENGUI-641)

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
