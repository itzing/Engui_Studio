---
id: ENGUI-692
title: Restore generated-media and upload route handlers omitted by staging filters
status: Done
---

Owner16021: investigate question-mark job previews and failed media loading without viewing prompts or assets.

## Root cause

Prior staging scripts excluded every path segment named generations/uploads instead of only production data roots. This omitted three legitimate source routes: `/generations/[...file]`, `/api/lora/uploads`, `/api/mcp/uploads/[token]`. Next's static public inventory still served older files, but results written after server startup had no fallback route and returned 404.

All five affected completed results and their thumbnails existed on disk. No model failure, missing files, regeneration or data repair was involved.

## Repair and validation

- Rebuilt the preserved working tree with path-aware data-root exclusions; restored all three routes without modifying their runtime implementation.
- Added `ops/build_snapshot.py` and two regression tests: preserve runtime routes containing data-like names, exclude actual production data roots, reject incomplete route manifests.
- Full build succeeds; all 180 route handlers are present.
- Synthetic PNG/video files created AFTER preview server startup pass HEAD/GET 200, exact synthetic byte comparison, prefix/suffix Range 206 and invalid Range 416.
- Production metadata-only checks: all ten affected links changed from HEAD404 to HEAD200; both LTX originals pass Range-HEAD206. Response lengths match filesystem stat sizes. No production media bodies, prompts, options, tags, or model outputs read.
- Build `bJGv-3A-00I8I4orNjcaq`; previous build `o4TQ6g_ag-TZN5VbA6iCe` retained for rollback. Active-work guard clear, service active and four health routes HTTP200. No generation submitted, user data unchanged, 1803 baseline source files preserved.
- Evidence: `/home/engui/engui-runs/engui-692-20261228` (sanitized HEAD reports, route coverage, synthetic checks, deployment and cleanup receipts).
