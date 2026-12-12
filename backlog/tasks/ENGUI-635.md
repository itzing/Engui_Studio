---
id: ENGUI-635
title: Mobile-only workspace tag dictionary editor
status: Done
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
- [x] Synthetic API/UI tests, scoped type/lint checks, isolated build and safe deployment.
- [x] Keep only one previous known-good build; remove completed temporary build/test data.

## Rollback
Restore the prior production build; the new additive table can remain unused. Preserve the migration database backup separately. Never replace the live database with a stale backup during an ordinary code rollback.

## Checks before deployment
- 24 synthetic checks passed: 15 real-SQLite API cases and 9 mobile component cases. Includes workspace scoping, persistence, duplicate normalization, stale edit rejection, error sanitization and late workspace-response discard.
- New source/tests have no type diagnostics. The touched MobileGalleryScreen has the same 4 pre-existing diagnostics as HEAD; no introduced diagnostics. Whole-repo tsc remains non-green due to unrelated existing errors.
- Scoped lint: no errors, 3 existing Gallery warnings. Additive SQL verified twice on a synthetic database; existing gallery rows unchanged and workspace cascade works.

## Delivery
- Source `300010b` pushed under the owner identity. Production build `RgXsKBeY4brT0wHzcjUra` deployed successfully; mobile editor, mobile Gallery and root page return HTTP 200. Served changed client bundle matches the candidate bytes. Unscoped dictionary request returns HTTP 400 before reading content.
- Chromium and WebKit each passed the synthetic mobile Gallery-entry, create, reload persistence, edit, disable/filter/enable, duplicate-error, cancel and responsive checks at widths 320/375/390/430. No uncaught browser errors. No production content or vocabulary was fetched for verification.
- Additive migration applied after a verified private database backup at `/home/engui/engui-db-backups/database.before-tag-dictionary-20261212.db`. Existing Gallery data was not queried or rewritten by the migration.
- Two deployment preflight failures (script quoting, then old backup-directory permissions) occurred before migration. Each restored the previous service automatically. Both issues were corrected and the final deployment passed.
- The isolated preview was stopped and disposable staging/test databases removed. Only rollback build `qG-3NVrUi_VbI_d2Uqjlb` remains at `/home/engui/engui-runs/engui-635-20261212/previous.next`; the older rollback was removed after verified health. Free disk: 494.04 GiB.
- Desktop/MCP code and existing automatic Gallery enrichment unchanged. No recognition or batch processing enabled.
- Technical audit: `/home/engui/engui-runs/engui-635-20261212` (logs, browser results, deployment and cleanup receipts; no real media/prompts/tags/results).
