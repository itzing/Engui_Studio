---
id: ENGUI-629
title: Advanced MCP upscale controls with backward-compatible UI endpoint
status: Done
created_date: '2026-11-28'
labels: [mcp, upscale, endpoint]
---

Owner15191 approved full rollout; GPU validation only on small images, no video inference.

## Acceptance
- Strict optional versioned endpoint contract, current SeedVR/RIFE models retained.
- MCP mode/resize/seed/noise/color/temporal/interpolation/export/memory controls, defaults and incompatibilities discoverable.
- Old UI and MCP requests retain their old execution path. No desktop/mobile UI changes.
- Pure interpolation bypasses SeedVR; image output PNG/JPEG/WebP and video codec/CRF/audio controls.
- Frozen effective plans with computed dimensions/FPS, secure dispatch, no ignored unknown inputs.
- Unit/contract tests without video inference; GPU smoke only small synthetic images.
- Preserve existing model weights and pinned source revisions in a full image build; rollback endpoint image + app build. The private previous-image overlay could not be built; the original public base/build recipe is retained.
- Commit/push/build/deploy both repositories, verify MCP and legacy image request.

## Delivered
2026-11-28: source040cfb2 deployed as build TmIErfH1gjWEI4aF57tTq; MCP2.11.0/41 tools verified live. Prior build retained.
Worker e5a2fcd built/pushed after one registry HTTP500 retry; legacy128px image ->256pxPNG and advanced MCP128px ->192pxWebP passed, encrypted output decrypted and original hash verified. Output saved to Upscale, no duplicate Draft. Only these two small images were inferred; no video inference. Live UI routes200. Evidence: /home/engui/engui-runs/engui-629-20261128.
