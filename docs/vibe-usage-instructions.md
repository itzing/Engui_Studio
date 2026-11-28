# Vibe usage instructions
ENGUI-630, owner request 2026-11-28.

## Contract
- Optional When to use textarea in the existing shared Vibe Manager. Supports save, clone, dirty navigation, search, trash/read-only and restoration.
- Storage: VibePreset.usageInstructions, non-null text with empty default; trim and max 8000 characters. No automatic extraction/population.
- UI create/update and MCP create/update accept the field. Omitted update preserves it; empty string clears it. Old clients remain valid.
- MCP list/get and active preset summaries expose guidance so agents can choose an appropriate Vibe; list_vibes query also searches guidance.
- This is advisory selection metadata, not prompt text and not permission to run tools. Only baseDescription is applied when vibeId is explicitly selected. No automatic selection, model restrictions, LoRA association or prompt changes.
- Guidance participates in optimistic editRevision, but not generationVibe snapshots. Metadata-only changes do not invalidate prepared generation.
- Historical MCP receipts may omit the field; current reads return a string.

## Migration and rollout
Apply prisma/migrations/20261128_vibe_usage_instructions.sql once after a SQLite backup; regenerate Prisma client; deploy compiled application. Existing values are preserved and default to empty. Rollback the application, not the additive column, to retain entered guidance.
Tests cover UI/API/MCP round trips, omitted/empty/invalid values, metadata-only stale edit revisions, and exact provider prompt isolation. No inference needed.
