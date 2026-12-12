# Mobile tag preview — ENGUI-636

## Scope
Owner15323: next manual testing stage, Mobile only. Owner reviews all semantic quality; agent never inspects real content or vocabulary/results.

## Approach
Use the existing local vision model and workspace dictionary. A separate preview record per asset retains the latest explicitly requested test. Async execution lets the UI poll/reopen without a long HTTP connection. No gallery scanner or auto-tag writer is added.

Alternatives: a synchronous call is simpler but fragile on mobile disconnects; a full durable batch worker is premature before owner quality acceptance. Choose bounded single-item async tests, with interrupted work surfaced for explicit retry after restart rather than silently rerun.

Image uses original; video uses its saved cover only. Prompt evidence is evaluated separately, never presented as visual confirmation. `both` permits either evidence source, reported independently. Unknown/unclear stays explicit; no invented confidence percentages. Output is constrained to enabled dictionary IDs.

Results stay in a dedicated no-store endpoint, not Gallery/MCP payloads. Keep only the latest preview for each asset, with vocabulary/asset/model/rule versions and stale indication. No media or prompt copies in preview storage, no raw model outputs or exception bodies in logs.

## Rollback
Restore previous .next; additive preview table can remain unused. Keep migration backup separately. Never restore an old DB over current user data.
