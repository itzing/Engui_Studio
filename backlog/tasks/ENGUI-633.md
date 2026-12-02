---
id: ENGUI-633
title: Add source-image prompt prefix to Create Video and MCP
status: Done
assignee: [OpenClaw]
created_date: '2026-12-02'
labels: [create-video, desktop, mobile, mcp]
---
## Scope
Owner15256 requests an Add prompt checkbox. Owner follow-up explicitly includes MCP. Desktop/mobile/tablet share one form. Off by default; prepend the source image saved resolved prompt (original fallback) only at submission, keep the editable video prompt separate, persist the toggle in workspace/model drafts and reuse without doubling. Missing saved source prompt blocks checked submission with an actionable notification; no vision-generated substitute.
MCP currently has no video generation adapter. Add bounded WAN22 image-to-video prepare/review/start support with addPrompt, source ownership/freshness checks, discovery and guide. Enable only WAN22 in operator policy under this explicit authorization; retain other model approvals. No paid validation jobs.
## Acceptance
- [x] Checkbox works across desktop/mobile, replacement/removal cannot reuse stale source metadata.
- [x] Backend composes source literal text before resolved video prompt; options preserve base text for reuse.
- [x] MCP discovery/schema/plan/dispatch/preservation verified with isolated fake provider.
- [x] Focused regression tests, lint/types, isolated production build, push and deploy.
## Rollback
Retain prior .next and operator policy backup. Revert scoped changes; no schema migration.

## Verification so far
- 116 targeted UI/backend/reuse/preset/orientation tests pass, including desktop/mobile checked/unchecked, repeated submissions, source replacement, saved toggle and editable prompt reuse.
- Seven WAN22 MCP protocol/provider tests pass with a mocked provider, including encrypted final prompt, exactly-once dispatch, source ownership/orientation/metadata rejection, policy fencing, video Draft preservation and original download. Existing image/upscale MCP regressions pass. Catalog policy fixture updated for the newly discoverable WAN22 model.
- Scoped source TypeScript: zero diagnostics; scoped ESLint: zero errors (existing and explicit-any warnings).
- Additional legacy create-drafts and create-drafts-v2 suites fail five tests because their browser mock has no sessionStorage; identical five failures confirmed against unmodified 8d933cb in an isolated baseline. No related production regression introduced.
- Durable evidence: /home/engui/engui-runs/engui-633-20261202. No paid inference.

- Final gates: 116 UI/backend/reuse tests and 96 MCP integration tests passed. No source TypeScript or lint errors.

## Deployment
- Source commit `368e65f` pushed to origin/main under owner identity.
- Production build `qG-3NVrUi_VbI_d2Uqjlb` deployed; service active, desktop `/` and mobile `/m/create` HTTP 200. Changed Add prompt client asset served byte-for-byte from the deployed build.
- Live MCP protocol smoke discovered `engui_prepare_video`, its addPrompt input, and wan22 available=true. Existing z-image owner-disabled state retained. Temporary smoke credential revoked; zero provider/generation calls.
- Only wan22 appended to existing operator approvals. Previous build and original policy retained in run directory (`previous.next`, `operator-policy-before.json`). All restart guards were idle. No database migration or production media edits.
