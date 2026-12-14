# ENGUI-645 — Mobile Ask model in Gallery and Job Details

Status: Done
Owner authorization: Telegram15521, 2026-12-14.

## Scope
One reusable English-only Ask model panel in Mobile Gallery Details and Mobile Job Details (per output). Local Qwen3-VL8B and encrypted RunPod32B. Question + image only, never dictionary or generation prompts. Video uses saved gallery cover or privately extracted first job-output frame; no Gallery membership creation. Persist question, answer, model and background state. Cancel/idempotency/reload/workspace isolation. No Desktop/MCP changes or production content inspection.

## Verification and release
Synthetic SQLite/API/provider/UI tests and isolated Chromium/WebKit. Additive table with DB backup; isolated production build and guarded service restart. One known-good app rollback retained. Existing cloud image/protocol unchanged. No paid or owner-content inference for development.

## Verified delivery
- Source `88f0361786b46bf40314dd16ce7f532b19837da9`, production build `gl9RBxKDK8VgzXolt_MHL` deployed. Mobile Gallery/Job pages HTTP200, unscoped private API rejects with400, exact served Ask model chunk checked.
- 103 focused synthetic tests passed (including existing tag preview/provider/transport regressions). Chromium and WebKit passed Gallery leave/return, Job output selection without Gallery save, persisted question/model/answer, cancellation, literal text rendering and 320px layout.
- Synthetic video extraction produced an uncropped768x384 frame from1200x600; invalid/traversal/foreign/symlink inputs rejected and temporary files removed. No owner media, dictionary, generation prompts or recognition outputs inspected; no real or paid inference submitted.
- Scoped lint/diff checks passed. TypeScript remains at126 pre-existing diagnostics, with no added diagnostics.
- Additive `ask_model_runs` table applied with DB backup `prisma/backups/pre-engui-645-20261214.sqlite`. Source/workspace deletion cascades; existing records untouched. Cloud worker image/settings unchanged.
- Exactly one rollback: `engui-645-20261214/previous.next` (build `5Eydqf3nuyZDiUXWQG3V1`). Synthetic preview stopped, staging and older rollback deleted;490.81GiB free. Small audit receipts remain.
