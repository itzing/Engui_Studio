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

## Shipped behavior
Mobile Gallery: open an image/video’s Details and use Test tags there. Owner15332 removed the tile action to reduce Gallery overhead; old standalone test links redirect to Details. Opening the page never starts recognition automatically. Leaving the page does not cancel the test; reopening retrieves the latest preview. Test again replaces that preview, never Gallery tags. Cancellation is available during model startup as well as inference.

The local installed Vision Prompt Helper is reused; its existing mode controller switches off the text helper before vision to fit GPU memory. Only local port 8013 is supported by this first adapter. No new model downloads or cloud calls.

Technical limits for this first preview: up to 100 enabled definitions, batches of at most 8, 8000 saved-prompt characters when prompt evidence is requested, static local PNG/JPEG/WebP up to 25 MiB/40 MP, downscaled to a maximum 768-pixel edge for inference. Input beyond limits produces a fixed error rather than silent truncation. One manual test at a time; 15-minute timeout. Video bytes are never opened; unavailable covers produce an explicit error. `both` permits either source, while the result keeps each evidence decision separate.

Tests use artificial shapes only. The owner evaluates actual recognition quality in the UI. Do not fetch production content or results during later troubleshooting; use sanitized codes and status/timing metadata.

Owner15336 / ENGUI-638: doubled the saved-prompt character ceiling to 8000. This does not change the local model context (4096 tokens) or its 300-token output budget; character and tokenizer limits are distinct. Combined video/source prompts include the two-newline separator. No silent truncation.
