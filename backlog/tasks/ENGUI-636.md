---
id: ENGUI-636
title: Mobile manual visual tag preview
status: Done
assignee: [OpenClaw]
created_date: '2026-12-12'
labels: [mobile, gallery, tagging]
---

Owner15323 authorizes next step after dictionary. Follow AGENTS.md strictly: synthetic fixtures and content-free diagnostics only.

## Acceptance
- Mobile Gallery item Test tags; persisted single-item preview, cancel and retry.
- Enabled workspace dictionary only; independent image/cover and saved prompt evidence, no invented tags.
- Local configured vision model; bounded input/output and sanitized errors.
- No mutation of asset tags, automatic scan, Desktop or MCP changes.
- Synthetic contract/API/UI checks, real model synthetic protocol check, isolated build and deploy.
- Preserve one rollback and clean disposable artifacts.

## Delivered
- Source `58bc672` pushed under Artem Ovechkin; production build `lkL1qZYTmigpFe18iLyWU` deployed.
- Mobile Gallery selected item tag icon opens the Test tags screen; the same controls appear in item details. Manual start/cancel/retry, persisted latest preview, stale dictionary/source indication, separate visual and prompt decisions. No auto-apply or whole-gallery scan.
- Existing configured local Qwen3-VL-8B-Abliterated-Caption-it adapter; bounded local image/cover loading, constrained JSON decisions, enabled IDs only, fixed safe errors, global single-test concurrency. Service interruption requires explicit retry.
- 64 synthetic API/component/protocol/media tests passed. Scoped TypeScript comparison: zero introduced errors (four pre-existing Gallery diagnostics). Scoped ESLint: zero errors, seven existing warnings.
- Local model protocol check passed on generated neutral input in visual and text modes. Chromium and WebKit passed the full isolated synthetic Gallery-item workflow, actual-model image and video-cover requests, persistence, cancellation and 320/375/390/430 widths. No real media, prompts, dictionary or recognition outputs were inspected. No semantic quality assessment by the agent.
- Additive SQL verified twice on an artificial database, preserving tags and cascading preview deletion. Before production migration, private backup saved at `/home/engui/engui-db-backups/database.before-tag-preview-20261212.db`.
- Production mobile page/Gallery/root HTTP 200; no-workspace preview API HTTP 400 before any data access; served client bundle bytes verified. Existing asset tags and desktop/MCP implementations unchanged.
- Synthetic preview stopped. Staging/test database/older rollback cleaned after process/mount/symlink checks. Exactly one prior build remains: `RgXsKBeY4brT0wHzcjUra` at `/home/engui/engui-runs/engui-636-20261212/previous.next`. Free disk 493.78 GiB.
- Technical receipts: `/home/engui/engui-runs/engui-636-20261212`. Owner acceptance of recognition quality is still required before any bulk tagging implementation.
