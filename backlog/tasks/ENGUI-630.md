---
id: ENGUI-630
title: Vibe usage instructions in UI and MCP
status: Done
assignee: [OpenClaw]
created_date: '2026-11-28'
labels: [vibes, mcp]
---
## Scope
Add optional When to use guidance to existing workspace Vibes: edit/save/clone/trash in shared Vibe manager; read/write/discover with MCP. Never append guidance to prompts or auto-select a Vibe. Preserve omitted fields in older clients and existing records. No inference needed for this feature.

## Acceptance
- [x] UI and MCP persist, expose, clear and preserve usageInstructions.
- [x] Guidance changes participate in edit revisions, not generation snapshots.
- [x] Existing presets and generation remain compatible.
- [x] Targeted checks, additive migration, build, deploy, commit and push.

## Rollback
Restore prior application build; retain additive column and entered instructions.

## Verification
36 targeted checks passed; changed-source TypeScript: 0 errors; ESLint: 0 errors. Additive migration preserved all 24 existing Vibes. Final compatibility rerun and combined deployment with ENGUI-629 tracked under /home/engui/engui-runs/engui-630-20261128. No GPU calls for Vibe work.

## Delivered
2026-11-28: source040cfb2 deployed as build TmIErfH1gjWEI4aF57tTq; MCP2.11.0/41 tools verified live. Prior build retained.
Live MCP schema, list_vibes and list_presets expose usageInstructions; guidance documented. UI/API round-trip and exact prompt exclusion covered by26 MCP integration tests +10 image-Vibe tests. Existing24 Vibes preserved with blank guidance, no invented content. Evidence: /home/engui/engui-runs/engui-630-20261128.
