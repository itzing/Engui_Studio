# Mobile standalone GPU taggers

Owner15561, ENGUI-648 (supersedes ENGUI-647). Mobile Gallery Details and completed image/video Job Details only.

## Workflow
Choose WD EVA02, WD SwinV2, or both, then Run taggers. Select a Job output if there are several.
A Gallery video uses its cover; a Job video uses a private first-frame extraction.
GPU models run sequentially. Every completed model result is saved before the next starts.
Leaving the page does not cancel the comparison. Returning restores the latest comparison for that source/output.
Cancel stops unfinished work while retaining completed results. Each model has its own status/error/timing.
Changing Models to run does not filter or hide the last run's saved results.

Compare the exact union of built-in tag labels. No aliases, user dictionary or automatic tag assignment.
Show Matched by any / Disagreements / All scores, search, separate score cutoffs and paged output.
A missing vocabulary entry is Not in vocabulary, NOT a score of zero or a negative prediction.
Disagreements requires a shared label and different per-model cutoff decisions.
Scores are not calibrated accuracy probabilities and are not directly comparable between models.
EVA02 rating/character categories are retained and labelled; all scores remain available.
Defaults: EVA02 0.5296; SwinV2 0.2653 (author's general evaluation cutoff, not a universal confidence calibration).

## GPU runtime
Existing /home/engui/joytag-runtime/venv (ONNX Runtime GPU 1.20.2, CUDA12.4/cuDNN9.1).
SwinV2: SmilingWolf/wd-swinv2-tagger-v3 @627aef95638667ddcaa3ac8ae625e88ea5b02f51;10861 labels.
EVA02: SmilingWolf/wd-eva02-large-tagger-v3 @b25b82a03f7282e41aa2f257a52c7583b710bd1c;10861 labels.
Pinned SHA256 manifests/installers in workers/{eva02,swinv2}. Weights: /home/engui/models/wd-eva02 and /home/engui/models/wd-swinv2. Shared dependency lock: workers/taggers/requirements.txt.
No weights in git. Each request starts a short-lived GPU process; no idle VRAM and no CPU-only fallback.
Both WD models: white RGBA compositing/square padding/bicubic448/BGR NHWC float32 0..255; exported sigmoid is used directly.
CUDA provider is required; runtime errors are sanitized without owner payloads. Both use the same local CUDA dependencies.
No helper model switching, cloud jobs, or automatic fallback.

## Persistence and retirement
Content-scoped /api/mobile/taggers/{gallery|jobs}/{id}; jobs require outputId.
POST only requestKey + unique allowlisted models; DELETE only run id; GET read-only.
One admitted GPU comparison at a time;240s deadline; interrupted work fails explicitly, no automatic rerun.
Existing private joy_tag_runs table is reused with versioned resultJson model snapshots.
Retired JoyTag records remain stored without rewriting them, but are hidden from comparison. Mixed historical comparisons still show their EVA02 result. JoyTag POST selections are rejected. No schema migration or historical data deletion.
Workspace/asset/job ownership and cascades remain intact. Private results are not exposed through Gallery/MCP.

Removed dedicated mobile Test tags comparison and Ask model components/routes/execution code.
Their historical tables remain preserved for ownership/cascade deletion; they are no longer active UI features.
Safe source/media preparation was extracted before removal. General Local/RunPod Text/Vision Helpers remain unchanged.
Desktop, MCP, cloud worker images, manual asset tags and tag dictionary are not modified.

## Verification
Synthetic data only; owner alone evaluates recognition quality.
51 tests: API scope/idempotency/recovery/cancel/partial failure/legacy rows, no dictionary or Gallery writes,
GPU-only output contracts, model comparison, local filtering, safe media and general RunPod provider regressions.
Chromium and WebKit mobile390/320: navigation, selected Job outputs, model selection, independent saved results,
missing-vocabulary vs disagreement, partial error, literal text/XSS, no retired panels/API calls.
Prior GTX1060 synthetic EVA02 timing:3.25–3.33s total,0.58–0.60s inference. SwinV2:2.31–2.40s total,0.35–0.39s inference,10861 validated scores. CUDA graph profiling confirms zero heavy CPU operators. Peak whole-GPU allocation5157MiB with the existing vision model resident4045MiB (about1.1GiB additional).
EVA02 peak whole-GPU allocation5987MiB with existing local vision resident4045MiB; idle returns to prior allocation.
Latency is hardware/load dependent; insufficient GPU memory fails visibly, never silently falls back to CPU.
Build isolated from production. Deployment guarded against active work; current build becomes the sole rollback.


## JoyTag retirement and rollback
JoyTag is not installed/selectable after ENGUI-648. The directory named joytag-runtime is a SHARED CUDA environment still used by both WD models; do not delete it based on its legacy name.
The former JoyTag worker and weights are retained only alongside the ONE current previous application build for rollback. To roll back, stop the service, restore previous.next and the previous-workers/joytag + previous-models/joytag artifacts to their original paths, then start the service. They are not active runtime/model choices.
Retired-model artifacts are removed when that rollback is superseded, under the same active-reference checks as old builds.
