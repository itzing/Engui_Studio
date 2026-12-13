---
id: ENGUI-640
title: Replace Mobile tag comparison Qwen3.5 2B with JoyCaption Beta One 8B
status: Done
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

## Delivered
- Source e3e74a0 pushed; production build mh6LdfTpqSeUou4MIU7jW deployed with matching local router preset. Other three models/default unchanged.
- Both pinned JoyCaption artifacts verified against SHA-256. Existing CUDA runtime unchanged.
- 57 synthetic checks, scoped changed-source types, lint, isolated production build and Chromium/WebKit mobile workflows passed. Whole-project type check retains unrelated existing errors.
- English-only live synthetic protocol: JoyCaption model load 4.6s, image 16.9s, 8000-character prompt 26.7s. Structured output valid; one resident model; GPU allocation 3863MiB after inference. Baseline switch also passed. Timings are synthetic case observations, not quality or general speed claims.
- Service/root/Mobile Details health and served client asset verified. No DB/schema/tag writes or real media/prompts/vocabulary/result inspection.
- One rollback retained: engui-640-20261213/previous.next (kRiq-t8oGnhsBq21Rqetk), previous preset/unit. Retired Qwen2B weights retained only for that rollback. Older rollback and disposable build/download environments removed; 479.17GiB free.
- Audit: /home/engui/engui-runs/engui-640-20261213. Owner evaluates semantic quality in Details.
