---
id: ENGUI-632
title: Block video generation when source and output orientations differ
status: In Progress
assignee: [OpenClaw]
created_date: '2026-12-01'
labels: [create-video, desktop, mobile, validation]
---
## Scope
Owner15236: check source orientation against selected video dimensions before submitting a job on desktop and mobile. Use the shared VideoGenerationForm (also used by tablet). Compare landscape, portrait and square, not exact aspect ratio. Read the actual submitted source file, covering uploads, Gallery, drag-and-drop and restored/Reuse references. Check visible image/video inputs; text-only generation has no source check. Keep MCP/API workflows unchanged.

## Acceptance
- [x] A mismatched source blocks the generation request and local job creation, with an actionable English notification.
- [x] Same orientation with a different size/aspect ratio remains allowed; square is a distinct orientation.
- [x] Metadata loading/errors cannot bypass validation; repeated submits do not duplicate jobs.
- [x] Desktop/mobile tests cover mismatch, allowed submissions, corrected settings and no-source T2V.
- [x] Source changes committed under owner identity, isolated production build deployed and smoke-checked.
- [ ] Push owner-authored commits after GitHub authentication is restored (current credential rejected with HTTP 401).

## Rollback
Retain the previous production .next build; restore it and revert the scoped code change if needed. No preset or database migration, endpoint changes or live paid generations.

## Verification
- Both desktop/phone regressions failed before form integration and passed after the fix.
- 61 focused tests passed: shared form, source orientation/metadata decoding and preset behavior. Coverage includes mismatch/correction, matching orientations with different aspect ratios, square inputs, restored/replaced files, active source video, metadata failure/timeout, duplicate submits and T2V bypass.
- Scoped ESLint: zero errors (existing form/test warnings only). Changed-source TypeScript: zero diagnostics.
- Source metadata uses intrinsic browser-decoded dimensions, not preview/draft dimensions. Decoding blocks submit and releases object URLs. Invalid/unreadable metadata is not accepted.
- Source commit `0b6eddf` deployed as build `Vp8wEJBfjmNOXG5J_aF7l`; `engui-studio.service` active, `/` and `/m/create` return HTTP 200, changed client asset served byte-for-byte from the new build. Restart guard passed after existing jobs became safe to resume; no active workspace operations or uploads interrupted. Previous build retained at `previous.next` in the run directory. Evidence: `/home/engui/engui-runs/engui-632-20261201`.

## Remaining blocker
GitHub native credentials are unavailable (API401, independently confirmed by OpenClaw identity status). The owner was notified to reconnect GitHub in Settings → Agents → Tools. The functional change is already deployed; the source and deployment-record commits remain local until authentication is restored. No endpoint or MCP changes and no test generations.
