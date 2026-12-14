---
id: ENGUI-656
title: Find stable EVA02 microbatch capacity without custom GPU memory cap
status: Done
priority: medium
---
Owner15644 explicitly asks to remove the custom5376MiB CUDA arena cap from the synthetic benchmark and find the stable batch capacity. Omit gpu_mem_limit entirely; record runtime-reported default. Keep FP32/model/input448/provider other options unchanged; Qwen unloaded, Default remains paused. Search the OOM boundary in isolated processes, then repeat largest passing size across a sustained sequence and fresh sessions, lowering size if unstable. No owner-content inspection or production batching rollout.

# EVA02 uncapped batch capacity — ENGUI-656

## Verdict: VALIDATED

Question: How many448x448 images can the pinned EVA02 ONNX accept per batch repeatedly on the otherwise-free GTX1060-6GiB when our custom memory cap is removed?

Method: omit CUDA gpu_mem_limit provider option entirely and verify runtime reports its UINT64_MAX default. Other graph/model/FP32/provider/thread/preprocessing options unchanged. Independent processes find capacity boundary; repeat the highest passing size for25 consecutive measured batches with varying artificial color patches, plus two fresh model sessions with3 measured batches each. Validate output shape/range/finiteness; no CPU inference fallback. Capacity failures are isolated synthetic CUDA OOM; repeat adjacent failing size. Startup/warmup excluded from timed batches. No source media/prompts/tags/results inspected. This is measured stability under the documented idle-GPU conditions, not a guarantee under concurrent GPU workloads.

Evidence:
{
  "verdict": "VALIDATED",
  "customGpuMemoryCap": false,
  "runtimeGpuMemoryLimitBytes": "18446744073709551615",
  "maxStableImagesPerBatch": 21,
  "largestSingleCapacityPass": 22,
  "nextLargerBatch": 22,
  "nextLargerHasFailed": true,
  "firstOOMSearchBatch": 23,
  "sustainedBatches": 25,
  "freshSessions": 2,
  "batchesPerFreshSession": 3,
  "gpuPeakMiB": 6041,
  "sustainedMedianBatchMs": 7650.34,
  "sustainedMedianPerImageMs": 364.3,
  "maxGpuTemperatureC": 91,
  "defaultStatus": "paused",
  "counts": {
    "completed": 2277,
    "queued": 10636
  },
  "qwen": "inactive",
  "gpuMemoryUsedAndFreeMiB": "3, 6064",
  "productionChanged": false,
  "at": "2026-12-14T20:46:10.380365+00:00"
}

State: Qwen remains unloaded, Default intentionally remains paused and completed results preserved. All synthetic GPU processes ended; temporary task-owned coordination lock removed. No production worker change, deployment or auto-resume. GPU arena memory reported by nvidia-smi includes allocator reservations; do not treat it as tensor memory alone. The older5376MiB-cap maximum19 was configuration-dependent and superseded by this uncapped measurement, not an absolute device limit.
