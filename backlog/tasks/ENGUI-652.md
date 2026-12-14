---
id: ENGUI-652
title: Opaque mobile Gallery tag suggestion dropdown
status: In Progress
priority: high
---
Owner15609 reports transparent autocomplete suggestions overlapping controls and gallery.
Cause: bg-popover/text-popover-foreground and accent/muted tokens are not defined by this project's Tailwind theme. Use existing opaque secondary/foreground colors and supported gray/blue utilities for selection, hint text and focus. Limit change to mobile autocomplete; preserve search logic. Verify computed styles and layering with synthetic content in Chromium/WebKit, build/lint, commit/push and guarded deploy. No real media/tags/results opened; one rollback retained.

Validation:production build and focused lint passed. Chromium/WebKit computed-style checks confirm fully opaque rgb(30,30,45) dropdown, rgb(230,230,240) text, dropdown hit-testing above underlying controls and visible keyboard-selected rows. Existing synthetic touch/keyboard/AND search checks still pass. No additional unit tests for this styling-only fix.
