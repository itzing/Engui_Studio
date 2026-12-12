---
id: ENGUI-635
title: Mobile-only workspace tag dictionary editor
status: In Progress
assignee: [OpenClaw]
created_date: '2026-12-12'
labels: [mobile, gallery, tagging]
---

## Scope
Owner15314: start with the tag editor in Mobile only. Desktop and MCP are excluded. Follow AGENTS.md: synthetic data only, no inspection of real assets, prompts, vocabulary or recognition results.

## Acceptance
- [x] Mobile Gallery entry and workspace-scoped editor with name, optional recognition description, evidence source and enabled flag.
- [x] Add/edit/disable/re-enable; stable IDs; normalized duplicate protection and optimistic concurrency.
- [x] No changes to existing asset tags, automatic enrichment, model calls, desktop UI or MCP tools.
- [ ] Synthetic API/UI tests, scoped type/lint checks, isolated build and safe deployment.
- [ ] Keep only one previous known-good build; remove completed temporary build/test data.

## Rollback
Restore the prior production build; the new additive table can remain unused. Preserve the migration database backup separately. Never replace the live database with a stale backup during an ordinary code rollback.

## Checks before deployment
- 24 synthetic checks passed: 15 real-SQLite API cases and 9 mobile component cases. Includes workspace scoping, persistence, duplicate normalization, stale edit rejection, error sanitization and late workspace-response discard.
- New source/tests have no type diagnostics. The touched MobileGalleryScreen has the same 4 pre-existing diagnostics as HEAD; no introduced diagnostics. Whole-repo tsc remains non-green due to unrelated existing errors.
- Scoped lint: no errors, 3 existing Gallery warnings. Additive SQL verified twice on a synthetic database; existing gallery rows unchanged and workspace cascade works.
