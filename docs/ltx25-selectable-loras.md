# LTX-2.5 baked LoRAs

Desktop/Mobile LTX-2.5 uses two optional LoRA selectors with individual weights. Both off is the existing baseline. Choices are saved with drafts and Jobs for reuse. The selectors are a fixed LTX-only catalog, not the workspace WAN/S3 LoRA library.

## MCP

`engui_list_models` exposes `maxLoras: 2` and a baked `loras` catalog. `engui_prepare_ltx25_video` accepts optional `loras: [{id, weight}]`; omit it or pass `[]` for the base model. The same contract works with an optional owned source image (I2V) or without one (T2V).

IDs: `dr34ml4y-lt3x-v3`, `synthp`. Each ID may occur once. Weights must be finite numbers from -10 to 10, matching existing Engui input bounds, not a model-quality recommendation. Start at the adapter author's recommendation, otherwise1. Zero has no effect. No arbitrary paths, URLs, WAN high/low pairs, trigger-word insertion or prompt rewriting. Reconnect MCP clients after schema updates.

Selected IDs/weights are frozen in the plan, persisted in Job parameters and transmitted inside the existing authenticated generation payload. Existing ownership, original-image transport and explicit Gallery selection policy are unchanged.

## Worker

Both adapters are pinned and baked into the Docker image; no runtime downloads or volume dependency. SynthP down/up tensors are converted into A/B with each layer's alpha/rank scale applied. Build checks every pair and shape against the actual pinned base transformer and rejects unrecognized/orphan/nonfinite tensors. DR34ML4Y includes audio and cross-modal layers.

Each request gets an isolated pipeline wrapper with exactly its selected adapter set. The native `with_loras` stage is used by both distilled stages; the baseline wrapper is never mutated. Default model lifecycle/registry reuse remains intact, without retaining separate full GPU models per combination.

Rollout requires synthetic unit, MCP, browser and bounded GPU checks, with previous image/build retained for rollback. GPU timings separate initialization/model build from execution. Intended style quality is evaluated by the owner; tests do not inspect their prompts or media.
