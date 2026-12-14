---
id: ENGUI-652
title: Opaque mobile Gallery tag suggestion dropdown
status: Done
priority: high
---
Owner15609 reports transparent autocomplete suggestions overlapping controls and gallery.
Cause: bg-popover/text-popover-foreground and accent/muted tokens are not defined by this project's Tailwind theme. Use existing opaque secondary/foreground colors and supported gray/blue utilities for selection, hint text and focus. Limit change to mobile autocomplete; preserve search logic. Verify computed styles and layering with synthetic content in Chromium/WebKit, build/lint, commit/push and guarded deploy. No real media/tags/results opened; one rollback retained.

Validation:production build and focused lint passed. Chromium/WebKit computed-style checks confirm fully opaque rgb(30,30,45) dropdown, rgb(230,230,240) text, dropdown hit-testing above underlying controls and visible keyboard-selected rows. Existing synthetic touch/keyboard/AND search checks still pass. No additional unit tests for this styling-only fix.

Deployed 2026-12-14T19:41:46.135319+00:00; build Xga8pvHnDGBTXQ-m7jVEv, source 2aac8dd7c9b9aa8ee89af765f1cef2326e13d8c7. Gallery, indexing, carousel and root health checks all HTTP200. No database changes. Previous deployment retained for rollback; temporary isolated preview is stopped.
