# ENGUI-645 — Mobile Ask model in Gallery and Job Details

Status: In Progress
Owner authorization: Telegram15521, 2026-12-14.

## Scope
One reusable English-only Ask model panel in Mobile Gallery Details and Mobile Job Details (per output). Local Qwen3-VL8B and encrypted RunPod32B. Question + image only, never dictionary or generation prompts. Video uses saved gallery cover or privately extracted first job-output frame; no Gallery membership creation. Persist question, answer, model and background state. Cancel/idempotency/reload/workspace isolation. No Desktop/MCP changes or production content inspection.

## Verification and release
Synthetic SQLite/API/provider/UI tests and isolated Chromium/WebKit. Additive table with DB backup; isolated production build and guarded service restart. One known-good app rollback retained. Existing cloud image/protocol unchanged. No paid or owner-content inference for development.
