# Mobile JoyTag

Standalone local GPU classifier in Mobile Gallery Details and Mobile Job Details.
Not JoyCaption, not a language model, and not part of Test tags or the workspace tag dictionary.
The owner alone reviews recognition quality.

## Owner workflow

Open Details, choose an output for a multi-output Job, press **JoyTag**.
For video the Gallery cover / Job first frame is used. Nothing is added to Gallery automatically.
Leave and return to see saved status and scores. Cancel stops the computation; late output cannot overwrite cancellation.
Every one of the model's 5,813 scores is retained. The UI starts at the author's 0.4 threshold.
Search and change the score filter without inference; **Show all** exposes low scores too.
Scores are not calibrated accuracy probabilities. No asset tags are changed.

## Runtime

Pinned fancyfeast/joytag revision 6b7f16331a6ccf0fdce37d5a9564715f6e772b22.
Model manifest: workers/joytag/model-manifest.json. Runtime: /home/engui/joytag-runtime/venv.
Weights: /home/engui/models/joytag. Install GPU dependencies from workers/joytag/requirements.txt.
Pascal-compatible CUDA 12.4 / cuDNN 9.1 and ONNX Runtime GPU 1.20.2; CPU-only fallback is rejected.
Preprocessing: EXIF orientation, RGB, white square padding, bicubic 448x448, CLIP normalization.
No crop. Input is sent through a private subprocess pipe, not a public endpoint.
No owner content in logs. The process receives no prompts or dictionary.
Job frame temporary files are removed by the shared private media resolver.

## State and limits

Private content-scoped /api/mobile/joytag/{gallery|jobs}/{id}; jobs require outputId.
GET reads only; POST accepts only an idempotency requestKey; DELETE accepts a run id.
One inference at a time, shared admission with manual visual tests; no helper model switching.
Independent additive joy_tag_runs table with workspace/source cascade ownership.
Result rows are hidden from ordinary Gallery and MCP APIs.
120-second deadline. Interrupted runs fail explicitly after process restart; never silently replay.
Latest run per target/output is displayed; completed historical rows remain stored.
Desktop, MCP, cloud workers, existing models, tag dictionary and tag assignment are unchanged.

## Technical verification

Use synthetic images and placeholder scores only. Never inspect owner inputs/results.
Tests cover workspace isolation, selected Job outputs, no writes to Gallery/tags, result persistence,
idempotency, cancellation, recovery, CUDA-only response validation, local filtering, and mobile browser navigation.
Migration: ops/joytag-migration.sql, applied under service stop after a private SQLite backup.
Rollback uses the one previous application build; the additive table stays to preserve newer results.

## Measured GTX 1060 result (synthetic only, 2026-12-14)

ONNX output is Gemm logits; the adapter applies sigmoid once. CUDA execution verified with provider profiling.
ALL vs EXTENDED graph optimization both ran at about 91–97 ms warm; keep default ALL.
Session load 0.4–0.6 s. Exact fresh-process image requests: 1.36–1.47 s total,
0.27–0.30 s first inference, all 5,813 scores validated without inspecting labels.
About 600 MiB additional device memory in the benchmark with the existing vision model still resident.
Use a short-lived GPU process so idle JoyTag holds no VRAM; no extra persistent daemon/model switching.
These are local synthetic timings, not recognition-quality measurements or a guaranteed latency.
