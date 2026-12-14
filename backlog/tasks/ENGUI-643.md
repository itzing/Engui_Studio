# ENGUI-643 — Shared adaptive tag executor and one cloud job

Status: Done
Owner authorization:15453, 2026-12-14.

## Design
Shared Python executor, used by local Engui adapter and encrypted RunPod worker. Model-specific context profiles, actual chat-template/text tokenization, conservative image/output reserves; no fixed eight-tag grouping. Separate visual and prompt passes, one final validated result. Cloud test submits one durable encrypted job; cancel/idempotency and image cleanup retained. Ordinary helper chat contract remains compatible. Synthetic English-only validation; no protected owner content, Desktop tagging or MCP changes.

## Delivery
Implement tests, publish pinned worker update reusing baked weights, synthetic encrypted cloud proof, isolated Engui build and guarded deployment. One rollback retained; no owner inference or bulk tag writes.

## Delivery evidence
- Source: `109fee782f689cbbf3ad903a4c0039ced7e9ef6d`; published worker CI [49243312350](https://github.com/itzing/Engui_Studio/actions/runs/49243312350) succeeded.
- Worker: `itzing/engui-qwen3-helper@sha256:134ffb39abd6f5fdbd803baddbbcc2ca82c7eda84474305a256fff66fefd4f45`; original image retained in the private technical receipt for rollback. Existing endpoint/GPU/min0/max1 retained.
- 70 Vitest tests +22 Python tests passed; scoped lint passed. All four installed local models passed synthetic schema/evidence checks. Chromium and WebKit mobile flows passed. Global TypeScript has the same 125 existing diagnostic locations; no changed-path/new semantic errors.
- Live encrypted cloud ordinary-text compatibility passed. Exactly one synthetic tag job handled 100 tags with 2 visual +2 prompt passes, max batch 70 at context 16384; full combined schema validated. This is technical evidence only, not recognition-quality evaluation. Encrypted synthetic input cleaned up.
- Production build `TUXD6sgnfiiClRfO2f2SD`, guarded restart and HTTP/static-asset checks passed. No database or model-setting changes.
- One rollback remains: `engui-643-20261214/previous.next` (`w_0TSJb-CP9n3Itz4-30f`). Completed staging/test DB/older rollback removed; 478.79 GiB free.
- Earlier preview results remain available but outdated under the new rule version. No automatic rerun, gallery tag writes, Desktop tagging or MCP changes. Owner data/results not inspected.
