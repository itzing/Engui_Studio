---
id: ENGUI-634
title: Record owner-only quality review rules for visual tagging
status: Done
assignee: [OpenClaw]
created_date: '2026-12-12'
labels: [documentation, gallery, tagging]
---

## Scope

Owner15310 accepts a trust-based development boundary instead of mandatory hard runtime isolation. Record project-wide instructions for future visual tagging work; do not implement tagging in this documentation task.

## Acceptance

- [x] Root AGENTS.md assigns recognition-quality review exclusively to the owner.
- [x] Agents do not inspect real media, saved prompts, tag dictionaries, or recognition results, including through logs, API/MCP, browser tools, or delegation.
- [x] Technical validation uses synthetic fixtures and content-free diagnostics.
- [x] No separate infrastructure or permission redesign is required solely for hard isolation.
- [x] Preview-only first stage and later owner-approved batch processing are documented.

## Verification

Documentation reviewed against owner15310; git diff --check. No application code, production data, services, or model settings changed. Build/restart and recognition tests are not needed for this documentation-only update.

## Rollback

Revert the scoped documentation commit; no schema or runtime changes.
