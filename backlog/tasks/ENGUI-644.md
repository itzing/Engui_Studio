# ENGUI-644 — Retire three local tagging candidates

Status: In Progress
Owner authorization: Telegram15477, 2026-12-14.

## Scope
Remove Gemma E2B QAT, Qwen3.5 4B Heretic and JoyCaption 8B from Mobile Details selection and saved comparison display, local router presets and installed unused weights. Keep Qwen3-VL 8B Caption and protected RunPod Qwen3-VL 32B, including local/cloud helper switching. Preserve historical preview storage and existing gallery tags. No Desktop tagging/MCP changes or owner content inspection.

## Delivery
Synthetic registry/API/UI checks; isolated production build; push, guarded app/router restart; model configuration fallback only if a removed engine is selected. Delete exact retired weight directories after reference checks and successful deployment. Keep one previous app build and small runtime rollback configuration; removed weights can be redownloaded from pinned historical manifests if needed.
