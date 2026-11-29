---
id: ENGUI-631
title: Preserve Create Video dimensions when applying presets
status: Done
assignee: [OpenClaw]
created_date: '2026-11-29'
labels: [create-video, desktop, mobile, bug]
---
## Scope
Owner15226: applying a Create Video preset must not overwrite the current width/height. Fix the shared desktop/mobile/tablet preset application helper. Keep saved preset records, other preset parameters, selected source-image provenance and MCP behavior unchanged.

## Acceptance
- [x] Current width/height survive applying a preset with different dimensions.
- [x] Missing current dimensions keep model defaults instead of importing preset dimensions.
- [x] Other preset settings and current source-image provenance retain existing behavior.
- [x] Regression checks cover desktop and phone form usage.
- [x] Owner-authored commit pushed; production build deployed and smoke-checked.

## Rollback
Restore the retained previous production build and revert the scoped fix if needed. No database migration or preset-data rewrite.
## Verification
- Before the fix, both desktop and phone regressions reproduced the unwanted overwrite (1280 instead of the selected 576).
- After the fix: 42 helper/component tests passed, including dimensions, draft persistence, prompt and random-seed application.
- Changed-source TypeScript diagnostics: 0. Scoped ESLint: 0 errors, 1 existing unrelated `any` warning.
- The optional API route suite has five pre-existing failures from its missing `prisma.workspace.findUnique` mock. Reproduced unchanged in an isolated archive of baseline HEAD a3969cc; no API code changed.
- Isolated production build passed; source commit `f77809f` pushed as itzing/Artem Ovechkin. Build `nB5oAF2T5nJvQv24Zt0Zx` deployed to `engui-studio.service`. Desktop `/` and mobile `/m/create` return 200; the served client chunk matches the dimension-preserving build byte-for-byte. No active jobs/uploads/workspace operations at restart. Previous build retained at `previous.next` under the run directory. Logs: `/home/engui/engui-runs/engui-631-20261129`.
