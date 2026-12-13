---
id: ENGUI-640
title: Replace Mobile tag comparison Qwen3.5 2B with JoyCaption Beta One 8B
status: In Progress
assignee: [OpenClaw]
created_date: '2026-12-13'
labels: [mobile, tagging, vision]
---

Owner explicitly requests replacing Qwen3.5 2B with JoyCaption. All other models and surfaces remain unchanged.

## Plan
- Pin and SHA-256 verify matching JoyCaption Beta One Q4 GGUF and F16 projector.
- Replace the fourth allowlisted profile and router entry, with a new stable model key. Reject the retired key; preserve historical rows and rollback weights.
- Verify structured visual/prompt responses on synthetic English-only inputs with the existing pinned llama.cpp runtime; no semantic assessment or owner data reads.
- Run relevant protocol/API/UI checks and isolated production build. Guard active work, deploy app and preset together, verify metadata/static health.
- Keep one previous app build and previous preset. No schema migration, Gallery tag writes, bulk worker, Desktop or MCP changes.
