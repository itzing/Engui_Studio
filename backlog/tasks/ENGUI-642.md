# ENGUI-642 — Restore Mobile Details tag comparisons

Status: Done
Owner authorization: Telegram 15437, 2026-12-14.

## Scope
- Restore latest persisted comparison on Details entry, including non-default local + RunPod.
- Separate models selected for the next test from saved results (latest test / all saved models).
- Polling must not overwrite checkbox edits. No implicit inference on viewing.
- Accept all five advertised models through the Mobile POST contract.
- Synthetic-only regression and mobile Chromium/WebKit checks; no real media, prompts, dictionary or outputs inspected.
- Desktop/MCP, recognition logic and server queue semantics unchanged.

## Delivery
Deployed source73b0707 (main fix46d1f5b), production build `w_0TSJb-CP9n3Itz4-30f`.
- 40 synthetic component/API checks passed, including re-entry, next-selection independence, scoped late responses, polling edits and five-model POST.
- Chromium and WebKit mobile flows passed: leave while pending, return after completion, full reload, stale older result access, filters, explicit-start-only and cancellation.
- Scoped lint passed without warnings/errors. Repository TypeScript check reports125 other-file errors; no errors in changed source/test paths. No claim of global type cleanliness.
- Production service and mobile/desktop shell HTTP200; exact new mobile JS chunk verified. No DB migration, model configuration change, real-content inspection or inference.
- Retained only current rollback `engui-642-20261214/previous.next` (build XJ_89QO7Z9MpOo4dT-ZLY). Removed older rollback, staging and disposable browser DB after active-reference checks.
- Small audit receipts: `/home/engui/engui-runs/engui-642-20261214`.

## Remaining behavior
This fixes visibility/restoration, not queue durability. Comparisons continue across navigation but are interrupted by a server restart. Latest attempt per model is retained; no historical run archive or implicit retries.
