# Mobile local EVA02 tagger

Owner15574 / ENGUI-649 supersedes the earlier JoyTag and SwinV2 comparisons. Only **WD EVA02** remains selectable and executable. Retired results stay stored privately; historical mixed runs expose only their EVA02 result.

## Manual preview

Mobile Gallery Details and completed image/video Job Details retain the manual GPU preview. Select a Job output if necessary. Gallery images use the original, Gallery videos the saved cover; a Job video uses private first-frame extraction. Preview does not apply or change Gallery tags. It has its own persistent result, score cutoff/filtering and cancellation, independently of the automatic index.

POST `/api/mobile/taggers/{gallery|jobs}/{id}` accepts only requestKey + `models:["eva02"]`; jobs also require outputId. Retired/unknown/duplicate model keys are rejected. The workspace-scoped `joy_tag_runs` history remains private. General Local/RunPod Text/Vision Helpers are unchanged; retired VLM Test tags and Ask model stay removed.

## Automatic indexing

See [Gallery index](visual-tag-index.md) for the separately authorized automatic workflow, shadow replacement, queue, exact tag search and saved Mobile carousel/Flow feeds. Initial activation is **Showdown only**. Manual preview and batch share GPU admission; pause the batch if a manual check is needed immediately.

## Runtime

EVA02: SmilingWolf/wd-eva02-large-tagger-v3 @b25b82a03f7282e41aa2f257a52c7583b710bd1c, 10861 built-in labels. Default cutoff0.5296; model scores are not calibrated certainty. Pinned manifests in `workers/eva02`; weights `/home/engui/models/wd-eva02`. The legacy-named `/home/engui/joytag-runtime/venv` is a shared CUDA dependency environment and MUST remain installed.

White RGBA compositing, square padding, bicubic448, BGR NHWC float32 0..255, direct exported sigmoid scores. CUDA required; no CPU-only fallback. Manual preview uses a short process; the automatic queue reuses one resident process and releases GPU memory after idle/pause. Private pipes and sanitized errors; no payload logging.

Synthetic resident proof:12 inputs in one process, first response2742ms, subsequent median409ms including pipe exchange, model inference median380ms on the GTX1060. Recognition quality remains the owner's responsibility.

## Retirement and rollback

SwinV2 adapter and weights are removed from the active installation and retained only with the one previous648 app build. That rollback needs `previous-workers/swinv2` and `previous-models/wd-swinv2` restored to their original paths. Older JoyTag rollback artifacts are removed after the649 deployment is verified. Current EVA02, shared CUDA runtime, historical private results and production originals are preserved.
