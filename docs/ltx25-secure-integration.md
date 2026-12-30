# Protected LTX-2.5 Integration

Status: Deployed 2026-12-28 after protected synthetic GPU proof and production verification.

Owner15731 authorizes Desktop, Mobile and MCP. Blender-specific conditioning is excluded. No other disabled MCP models are authorized.

## Approach

An in-place LTX2 upgrade is possible but would change an existing model contract. Prefer a separate model ID `ltx25`, display name `LTX-2.5`, and its own RunPod endpoint. Start with the official 22B distilled text/image-to-video pipeline, fixed eight-step schedule and CFG1, with synchronized audio in the result. A ComfyUI wrapper is an alternative, but the official Python pipeline provides a smaller explicit serverless interface. Do not add a control-video adapter or unrelated generation modes.

## Security and Packaging

- Reuse Engui's AES-256-GCM envelope/DEK wrapping for prompt, source image and resulting MP4, including its audio track. Bind every envelope to job, model, attempt, direction and media role. Reject plaintext, tampered, cross-attempt or mis-scoped payloads.
- Keep RunPod, transport and storage credentials server-side. No credential values in browser/MCP replies, source, image layers, process arguments or technical logs. HF access is a build-only secret; model downloads occur during image construction, not worker startup.
- Pin official code, complete component revisions, dependency versions and the final container digest. Include required licenses. Verify distribution/registry visibility complies with model terms before publishing baked gated weights.
- Reuse encrypted object transport, durable job supervision, cancellation, retry/idempotency boundaries and cleanup. Decrypted data exists in the trusted worker during inference; transport encryption is not confidential GPU computing.

## Integration and Verification

- Register independent endpoint settings, payload mapping, parameter validation and video/image input handling. Do not assume old LTX2 dimension/frame/runtime defaults work for2.5. Model constraints: dimensions divisible by64, frame count8k+1; enforce bounded duration/resolution.
- Desktop/Mobile share model controls and existing job/result presentation. MCP needs discoverable capabilities, explicit T2V/I2V input schemas, preparation/execution validation, guidance and the owner-authorized policy entry. Preserve WAN22 semantics and all existing restrictions.
- Synthetic-only protocol tests cover Python/Node interoperability, missing keys, tampering, binding/path checks, output decryption and safe errors. CPU/offline runtime checks precede any paid GPU smoke.
- Benchmark a bounded synthetic clip, separating image pull/queue, initialization and inference; measure VRAM, execution time and cost before selecting permanent worker hardware. Do not promise performance or a VRAM minimum before measurement.
- Initially provision no warm workers and no unrelated quota changes. Do not redistribute existing endpoint worker limits without owner agreement. Expose a working model only after protected live proof; deploy Engui with source/build rollback and idle guard. Retain one rollback, preserve production data and migration backups, clean disposable artifacts.

## Resume and current implementation

- Owner supplied accepted-access HF credential; validated API200 and pinned checkpoint302. Build-only file0600 outside project; never included in image or runtime environment.
- Pinned model revision69ecadd4932572caf956135d41cbcdbd697aa442 and official code c3a7efb18256cba2d76cc32f5b47811d7c9ad642.
- BF16 split transformer, Gemma4 text encoder/projection, convolutional video VAE, audio VAE and spatial upscaler. Five files totaling71,094,963,980 bytes; manifest checks full SHA-256 during bake.
- Dedicated MCP tool `engui_prepare_ltx25_video` preserves the old WAN22 request schema. Shared start/get_batch/cancel/selection workflow; no automatic Gallery saving.
- Initial limits: 256..1280 dimensions, multiples64, max983040 pixels; 9..257 frames8k+1; 24/25/30fps. Default768x512,121frames,24fps; fixed distilled schedule, no arbitrary LoRA/negative-prompt controls in this first release.
- App implementation deployed from the validated isolated snapshot; all previously deployed659–688 changes preserved.

## Deployment and validation — 2026-12-28

- Endpoint: `7nuu6clc7hea6k`; private image `itzing/engui-ltx25@sha256:fe90ee6eddf58b062f2f3bc125e098b5eae6390650877a168d62e99371232f39`. GPU pool `BLACKWELL_96`, one GPU, min0/max1 workers, idle timeout5s; region not pinned. No persistent model volume or boot-time Hugging Face fetches.
- Production build `c1JTRpatSspFD2CrWd5rV`; previous build `cMdTovuWU_RHx1cZ4Mqmd` retained in the task run as the sole rollback. No schema migration. Only the new `endpoints.ltx25` setting and authorized `ltx25` operator-policy entry were added; other model settings/policies unchanged.
- Offline checks:21 focused application tests,9 final worker contract tests, production build, no changed-file type errors (existing repository type debt remains).
- Both real protected GPU tests passed:384x256,25frames,24fps, H264 video plus48kHz AAC audio,1.041667s. Outputs decrypted, probed and decoded; temporary encrypted inputs/results removed. These are bounded technical smoke tests, not quality or long/high-resolution benchmarks.
- GPU: NVIDIA RTX PRO6000 Blackwell Server Edition. Both tests peaked at36,319MiB allocated and37,436MiB reserved CUDA memory; do not infer a production VRAM minimum from this tiny workload.
- T2V: provider queue/start delay665.737s; worker execution16.855s; pipeline initialization3.181s; measured component builds5.491s; pipeline call12.300s. I2V: delay4.026s; worker execution18.487s; pipeline initialization3.191s; measured component builds4.808s; pipeline call13.178s. Queue delay includes provider scheduling/startup and is not pure model loading; pipeline execution includes component builds/encoding and is not pure inference. Billing was not independently measured.
- Chromium and WebKit, Desktop1440x1000 and Mobile390x844:4/4 synthetic production scenarios, two mocked submissions each (text and image), no page errors, no additional paid generation. Live read-only MCP tools/list discovers `engui_prepare_ltx25_video`; engui_list_models confirms configured/enabled/available. Reconnect MCP clients to refresh tool discovery.
- Existing Jobs selection workflow remains: no automatic Gallery save. Existing WAN22 semantics and disabled-model policy retained.
- Small receipts and exact task-only source patch are under `/home/engui/engui-runs/engui-662-20261227`; model/GPU receipts under workspace `runs/engui-ltx25-20261227`. The existing uncommitted production state was preserved; no aggregate commit or push of older tasks was performed.
