# ENGUI-642 — Restore Mobile Details tag comparisons

Status: In progress
Owner authorization: Telegram 15437, 2026-12-14.

## Scope
- Restore latest persisted comparison on Details entry, including non-default local + RunPod.
- Separate models selected for the next test from saved results (latest test / all saved models).
- Polling must not overwrite checkbox edits. No implicit inference on viewing.
- Accept all five advertised models through the Mobile POST contract.
- Synthetic-only regression and mobile Chromium/WebKit checks; no real media, prompts, dictionary or outputs inspected.
- Desktop/MCP, recognition logic and server queue semantics unchanged.

## Delivery
Pending tests, commit/push, isolated production build and guarded deployment. Retain one latest rollback only.
