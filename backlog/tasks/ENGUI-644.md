# ENGUI-644 — Retire three local tagging candidates

Status: Done
Owner authorization: Telegram15477, 2026-12-14.

## Scope
Remove Gemma E2B QAT, Qwen3.5 4B Heretic and JoyCaption 8B from Mobile Details selection and saved comparison display, local router presets and installed unused weights. Keep Qwen3-VL 8B Caption and protected RunPod Qwen3-VL 32B, including local/cloud helper switching. Preserve historical preview storage and existing gallery tags. No Desktop tagging/MCP changes or owner content inspection.

## Delivery
Synthetic registry/API/UI checks; isolated production build; push, guarded app/router restart; model configuration fallback only if a removed engine is selected. Delete exact retired weight directories after reference checks and successful deployment. Keep one previous app build and small runtime rollback configuration; removed weights can be redownloaded from pinned historical manifests if needed.

## Verified delivery
- Source `0e1aefbc69839e62c2594d295cb2ccfcb751fda3`; production build `5Eydqf3nuyZDiUXWQG3V1`; app health and exact served mobile static chunk verified.
- 72 Vitest and 22 Python tests passed. Chromium and WebKit mobile flows passed, including retired stale/running rows, two-model selection, leave/return and cancel. Lint passed; same 125 existing global TypeScript diagnostic locations, no new/changed-path errors.
- Local router now advertises only Qwen3-VL 8B Caption. General helper settings already selected the preserved model; no setting changes required. Cloud endpoint/image unchanged; no paid or owner inference submitted.
- Removed six verified unused GGUF/projector files, 12.3 GiB. Live-reference/unit/mount/symlink checks passed. Small pinned recovery manifest retained; no redundant weight backup. Historical preview rows remain stored but are excluded before result parsing and UI selection.
- One rollback `engui-644-20261214/previous.next` (`TUXD6sgnfiiClRfO2f2SD`), plus small previous router configuration. Restoring removed candidate support would require the pinned historical weight downloads; ordinary app rollback does not require restoring owner DB data.
- Isolated preview stopped, disposable staging/test DB and older rollback deleted; 491.07 GiB free. No owner media/prompts/dictionary/results inspection, gallery tag writes, Desktop tagging or MCP changes.
