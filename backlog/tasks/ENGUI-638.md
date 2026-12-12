---
id: ENGUI-638
title: Double Mobile Test tags saved prompt limit
status: In Progress
assignee: [OpenClaw]
created_date: '2026-12-12'
labels: [mobile, tagging]
---

Owner15336 requests doubling the saved-prompt limit. Raise 4000 to 8000 characters for image prompts and combined video/source-image prompts. Preserve full text, evidence separation, 100-tag maximum, model settings and preview-only behavior. Clarify error copy with actual limits. No Desktop/MCP changes or production content inspection.

## Validation and release
Synthetic API boundaries at 4001/8000/8001, combined video text and visual-only bypass; existing provider/component checks. Isolated production build; guarded restart; retain one previous build. Rollback by restoring previous .next; no DB migration.
