# ENGUI-646 — Standalone local JoyTag in Mobile Details

Status: In Progress
Owner authorization:15537,2026-12-14.

Separate JoyTag action and raw built-in tag scores in Mobile Gallery Details and Mobile Job Details. No dictionary mapping, saved prompts, tag writes, auto Gallery save, Desktop or MCP. Local CUDA ONNX runtime only; no silent CPU fallback and no GPU helper switching. Persist background result/cancel and source/workspace ownership. All development checks synthetic; owner alone evaluates quality.

Verification: pinned model hashes, synthetic real inference structure, isolated API/provider/UI and Chromium/WebKit. Additive private result table, DB backup, isolated production build and guarded deployment. Retain one rollback.

Implementation ready: CUDA-only adapter, saved standalone results, threshold/search/paging; 44 focused synthetic checks, Chromium/WebKit mobile workflows, additive migration and build passed. Existing 126 TypeScript diagnostics unchanged. GPU proof: 5813 scores,1.36–1.47s full fresh-process request,~600MiB additional VRAM. Production deployment pending.
