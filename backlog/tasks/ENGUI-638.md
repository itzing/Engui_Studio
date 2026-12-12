---
id: ENGUI-638
title: Double Mobile Test tags saved prompt limit
status: Done
assignee: [OpenClaw]
created_date: '2026-12-12'
labels: [mobile, tagging]
---

Owner15336 requests doubling the saved-prompt limit. Raise 4000 to 8000 characters for image prompts and combined video/source-image prompts. Preserve full text, evidence separation, 100-tag maximum, model settings and preview-only behavior. Clarify error copy with actual limits. No Desktop/MCP changes or production content inspection.

## Validation and release
Synthetic API boundaries at 4001/8000/8001, combined video text and visual-only bypass; existing provider/component checks. Isolated production build; guarded restart; retain one previous build. Rollback by restoring previous .next; no DB migration.

## Verification and delivery
- Source 6bc0c089a79ab391227048d8970f575efe350ac5 pushed; build GIZzXhewDhIXYTmD97S2P deployed and service healthy. Gallery/Details/root HTTP 200; live client bundle bytes match candidate.
- 34 synthetic API/provider/component tests passed; scoped ESLint and diff check passed.
- Real local tokenizer checks on artificial 8000-character English/Russian text with 8 synthetic definitions: 2083/2929 input tokens plus 300 response budget, within unchanged 4096 context. This is not a guarantee that every 8000-character string fits, nor a quality assessment.
- No production content, dictionary or results inspected. No data migration, model/service-config, Desktop or MCP change.
- One rollback s0rx48OVR53VB0PgBOgSv retained at /home/engui/engui-runs/engui-638-20261212/previous.next. Disposable staging/test DB and older rollback removed; 493.77 GiB free.
