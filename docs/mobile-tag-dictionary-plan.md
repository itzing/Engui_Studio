# Mobile tag dictionary — ENGUI-635

Owner15314, 2026-12-12. First implementation stage only: a mobile vocabulary editor, not recognition.

## Product

Entry: Mobile Gallery → Tag dictionary (`/m/gallery/tags`). Each workspace owns its definitions. A definition has a stable ID, name (1–80 characters), optional model-facing description (up to 2000 characters), allowed evidence source (`visual`, `prompt`, `both`) and enabled flag. Visual includes an image or a video cover. Disabled definitions remain editable and can be re-enabled. Names are unique within a workspace after Unicode/whitespace/case normalization. The list supports local search and active/disabled filtering.

No existing gallery tags are imported, rewritten or deleted. No model selection, inference, Test tags action or whole-gallery worker is included. Desktop and MCP surfaces are untouched. Descriptions are stored verbatim (trimmed), not analyzed or rewritten.

## Implementation

Separate `TagDefinition` table and workspace-scoped `/api/tag-dictionary` routes. Server validation, sanitized errors and no body/output logging. PATCH requires the current revision; stale writes fail without replacing another edit. Workspace middleware and explicit owner predicates both apply. Responses are private/no-store. API is consumed by Mobile only; no MCP registration or changes to existing Gallery payloads.

UI fetches are bound to the workspace, discard late responses, clear content on workspace switches, and retain an unsaved form on failure. All visible text is English. No tag data is stored in browser localStorage or general debug output.

## Verification and release

Use an empty disposable SQLite database and neutral fixtures for API persistence, workspace separation, normalization, duplicate handling, malformed input, revision conflicts, disabling and sanitized errors. UI tests cover CRUD state, retry, search and workspace switches. Browser checks use only mocked/isolated fixtures, not the live gallery. Build in staging while production runs. Apply only the additive SQL migration after a database backup, deploy when jobs are idle, and verify technical health without reading protected content. Retain one prior build and clean disposable artifacts.
