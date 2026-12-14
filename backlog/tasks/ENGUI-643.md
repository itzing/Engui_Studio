# ENGUI-643 — Shared adaptive tag executor and one cloud job

Status: In progress
Owner authorization:15453, 2026-12-14.

## Design
Shared Python executor, used by local Engui adapter and encrypted RunPod worker. Model-specific context profiles, actual chat-template/text tokenization, conservative image/output reserves; no fixed eight-tag grouping. Separate visual and prompt passes, one final validated result. Cloud test submits one durable encrypted job; cancel/idempotency and image cleanup retained. Ordinary helper chat contract remains compatible. Synthetic English-only validation; no protected owner content, Desktop tagging or MCP changes.

## Delivery
Implement tests, publish pinned worker update reusing baked weights, synthetic encrypted cloud proof, isolated Engui build and guarded deployment. One rollback retained; no owner inference or bulk tag writes.
