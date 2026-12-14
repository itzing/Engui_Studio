---
id: ENGUI-655
title: Benchmark EVA02 GPU microbatches with Qwen unloaded
status: Done
priority: medium
---
Owner15632 authorizes intentional pause of Default tagging, unloading local Qwen and testing safe/fast EVA02 batch sizes. Preserve existing completed work. Synthetic inputs only, CUDA only; measure warm inference/image and peak VRAM; independent processes isolate OOM. No production worker change or automatic resume yet. Previous batch notifier stopped before intentional pause. Temporary helper-mode lock coordinates GPU access; remove only this task's lock after testing. No app build/restart for benchmark-only work.

# EVA02 GPU microbatch spike — ENGUI-655

## Verdict: PARTIAL

Question: Which batch sizes run locally with Qwen unloaded, and do they materially accelerate EVA02?
Method: pinned existing ONNX model, artificial448x448 geometry only, FP32 NHWC BGR, independent CUDA sessions per size, warm inference timings, sampled process/GPU memory. CUDA arena cap5376MiB leaves device headroom; this is a bounded operating test, not an absolute physical memory maximum. No owner media, prompts, vocabulary or recognition results inspected. Synthetic outputs checked numerically against single-image inference; max observed difference below2e-4. CPU profile nodes handle only tiny integer/boolean shape tensors; model arithmetic remains CUDA. No CPU inference fallback.

Evidence:
{
  "verdict": "PARTIAL",
  "qwen": "inactive",
  "defaultStatus": "paused",
  "counts": {
    "completed": 2277,
    "queued": 10636
  },
  "largestPassingBatch": 19,
  "firstOOMBatch": 20,
  "batch100": "oom",
  "cudaArenaLimitMiB": 5376,
  "recommendedBatch": 4,
  "warmSingleMs": 391.38,
  "warmFourMs": 367.01,
  "warmEightMs": 363.73,
  "fourPeakMiB": 2141,
  "eightPeakMiB": 5469,
  "fourInferenceSpeedupPercent": 6.6,
  "gpuMemoryUsedAndFreeMiB": "3, 6064",
  "productionWorkerChanged": false,
  "benchmarkProcessesFinished": true,
  "at": "2026-12-14T20:29:33.134798+00:00"
}

Recommendation: batch4 is the practical balance; batch8 is only marginally faster while reserving substantially more memory. Largest passing batch is a capacity observation, not a production recommendation. Batch100 fails memory allocation. Inference improves by only a single-digit percentage; no measured whole-pipeline speedup is claimed. Queue/database overhead would need separate implementation and measurement.

State: Default intentionally remains paused with all completed items preserved. Qwen service stopped, not disabled or deleted. Temporary helper-mode lock released and GPU benchmark sessions exited. Production worker still processes one image at a time; no app build/restart/deployment performed. To resume, explicitly use the existing scoped resume API and restart/update the aggregate batch monitor (its original elapsed-time baseline includes this intentional pause). Owner review/next instruction governs production changes.
