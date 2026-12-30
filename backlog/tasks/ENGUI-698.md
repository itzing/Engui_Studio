---
id: ENGUI-698
title: Explicit LTX-2.5 I2V image-source and video-metadata reuse across UI surfaces
status: Done
assignee: ['OpenClaw']
created_date: '2026-12-30'
labels: ['ltx25', 'gallery', 'reuse']
---

Owner16144: add LTX destination everywhere WAN I2V reuse exists, preserve WAN behavior.

## Acceptance

- Desktop/mobile/tablet Jobs, Gallery, details, fullscreen/preview and Carousel/TikTok expose explicit LTX actions.
- Photos replace only the destination LTX draft's source; preserve its prompt, settings and adapters.
- LTX videos restore compatible metadata, seed/fps/frame count/dimensions, source-image metadata and both LoRA slots/weights.
- No video output or cover masquerades as an original source image; metadata-only reuse clears stale images.
- Legacy requests remain WAN by default; explicit targets validated and workspace checks preserved.
- No generation is started by reuse. No provider/worker/MCP changes. Synthetic tests only; scoped commit and reversible deployment.
