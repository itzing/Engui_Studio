---
id: ENGUI-651
title: Mobile Gallery tag autocomplete and explicit AND search
status: In Progress
priority: medium
---
Owner15603: main Search tags field should suggest while typing, insert selected tag plus trailing space, allow another tag, and run AND search on Search/keyboard submit. Mobile only; no Desktop/MCP changes. Reuse indexed suggestion endpoint and existing default all-required query parser. Separate draft input from applied Gallery query; abort stale requests, preserve caret/focus, touch and keyboard selection. Preserve advanced saved-feed syntax and external filter updates. Synthetic tests/browser only; do not inspect real tag taxonomy/results/media. Build, commit/push, guarded deploy; retain one rollback.

Implementation: indexed suggestions for the token at the caret; choosing a tag inserts a trailing space and keeps focus. Explicit Search / keyboard submit applies the draft; ordinary tags retain AND semantics. Stale suggestions are aborted, keyboard selection/Escape and manual search during lookup failure are supported. Advanced filters/saved-feed query syntax remains intact.

Validation:19 synthetic tests passed (including exact AND vs OR database regression), Chromium and WebKit mobile touch/keyboard checks passed, production build and focused lint passed;69 pre-existing type diagnostics, none new. Desktop/MCP and real gallery content were not touched. Ready for guarded UI-only deployment; no database migration.
