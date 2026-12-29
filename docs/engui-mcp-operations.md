# Engui MCP operations

## Scope

Original implementation: ENGUI-582 through ENGUI-586. Subsequent owner-approved Claude ingress: ENGUI-587/588. Character authoring: ENGUI-589. OpenClaw remains unconnected. Paid generation is never part of deployment validation; tests use isolated fixtures and a mocked provider. See [character authoring](engui-mcp-character-authoring.md) and [public HTTPS](engui-mcp-public-https.md).

The server implements 23 workspace-bound character-authoring and concept-generation tools at `POST /api/mcp`. It is stateless Streamable HTTP using pinned `@modelcontextprotocol/sdk` 1.32.2. MCP sessions are not a workspace-selection mechanism. GET/DELETE are unsupported. This is a backend change, with no desktop/mobile UI additions.

## WAN22 image-to-video (ENGUI-633, MCP 2.12)
Owner explicitly requested MCP parity for Create Video Add prompt. The new engui_prepare_video tool prepares one WAN22 image-to-video variant and uses the existing durable start/status/cancel flow. Only wan22 is added to operator approvals; existing image/upscale policy entries remain unchanged. No T2V or LoRA adapter is added. Source bytes and historical source prompt are frozen; changed source/configuration invalidates unstarted work. Completed videos are preserved once in Draft. See [Add prompt design](create-video-add-prompt.md) and [prompt guide](engui-mcp-prompt-guide.md). Validation uses an isolated database and fake provider, never paid inference.

## Admission and credentials

- `ENGUI_MCP_ENABLED=1` admits requests and queued dispatch; absent/other values return 404 and prevent new dispatch. The worker still settles already accepted work and preserves originals.
- `ENGUI_MCP_ALLOWED_HOSTS`: comma-separated non-loopback host values, including port when present. Literal loopback is permitted. Configure the trusted TLS reverse proxy before remote access; no wildcard CORS is enabled.
- `ENGUI_MCP_ALLOWED_ORIGINS`: optional exact allowed browser origins. Native clients may omit Origin. No client is configured automatically.
- Every MCP protocol request requires `Authorization: Bearer <token>` and `X-Workspace-Id: <UUID>`. Cookies, tool arguments and query selectors cannot select scope. Tokens belong to exactly one workspace.
- Token generation uses 256 random bits and stores only a SHA-256 hash. Each token includes `read`; `generate`, `curate`, `cancel` are explicit. `curate` covers character/outfit/wardrobe authoring as well as image saving and reviews. The existing owner-authorized Fairy Tale credential remains valid; authoring deployment does not rotate it.

Run the CLI locally as the Engui service user, from the repository root:

```sh
npx tsx scripts/mcp/credentials.ts list <workspace-uuid>
npx tsx scripts/mcp/credentials.ts create <workspace-uuid> read,generate,curate,cancel 30 /private/path/token
npx tsx scripts/mcp/credentials.ts revoke <workspace-uuid> <public-token-id>
```

The optional new output file is created with mode 0600 and must not exist beforehand. Without it, create writes the token to stdout exactly once; use only an explicitly requested provisioning session, not general logs. Store a future client header using that client's secret-reference mechanism. Never commit a token. Revocation stops undispatched work but does not erase images or cancel accepted provider jobs.

## Durable generation behavior

1. Prepare validates the model/mode, current character and look, visible LoRAs, Vibe/wildcards and reference bytes. It persists exact seeds and fully resolved prompts; it performs no provider/helper inference or uploads.
2. Start atomically creates one batch per plan and fixed job IDs. Repeated request keys with identical normalized inputs return the original receipt. Different payloads conflict. A new key cannot start the same plan twice.
3. A database-backed worker leases one dispatch at a time per workspace. It checks authority and plan dependencies, then calls the shared Engui submission service through an internal frozen-prompt adapter. Public REST requests cannot select this adapter.
4. MCP RunPod submission makes one HTTP attempt. Confirmed 400/401/403/404/422/429 rejections are terminal; timeouts, missing acknowledgements and crashes after the durable provider boundary become `submission_unknown`. That state blocks remaining variants in the batch and never automatically resubmits.
5. Recorded provider acceptance is reconciled through the existing Job supervisor. Cancellation fences queued work and requests cancellation without claiming completion. A completion/cancellation race preserves the actual completed image.
6. Completed originals are copied unchanged to Draft using an atomic source/bucket membership key. Saving to Common does not remove Draft. Archival failure retries local preservation only. Automatic enrichment/helper inference is not run for MCP saves.
7. Reviews preserve history. `approved` is a client action requiring the owner's actual choice in the conversation; a token cannot independently prove that consent. Optimistic revisions prevent silent replacement. Character edits mark a reference stale; trash/deletion makes the source unavailable.

The bounded adapters are Krea2 and Z-Image text/image-to-image and Qwen one/two-reference edits. Pose conditioning, animation, sprite sheets and arbitrary URL import are not advertised. Image reads inspect static local PNG/JPEG/WebP originals referenced by owned gallery/job records; remote-only originals return `MEDIA_UNAVAILABLE` and are never fetched through an arbitrary URL. The production supervisor normally materializes originals locally. Preview output is WebP, at most 1024 px and 1 MiB; originals are untouched. Legacy static media exposure is unchanged.

## Limits and retention

Defaults: three variants, two active batches per workspace, one dispatch lane per workspace, two references, 25 MiB/source, 40 million decoded pixels, 128 KiB/request, 20/default and 50/max list page size. Preparation/start share 10 calls/minute/credential; other tools allow 120/minute. Effective limits are returned by get_context. Optional bounded overrides: `ENGUI_MCP_MAX_BATCHES` (1–50; this deployment uses 50 via `ops/systemd/engui-studio-mcp-limits.conf`), `ENGUI_MCP_PREPARE_PER_MINUTE`, `ENGUI_MCP_CALLS_PER_MINUTE`.

Plans expire after 24 hours if not started. Durable operation receipts are not automatically pruned. An explicitly retired receipt remains a tombstone and cannot create new work. Short-lived rate-limit counters are pruned by the worker. General audit logs contain public identifiers/status/duration, not prompts, secrets or image bytes; scoped plans hold canonical provenance. Prisma automatic query-error logging is disabled to avoid echoing persisted input snapshots.

## Migration and deployment

```sh
python3 scripts/mcp/migrate.py --database /absolute/path/database.db --backup /private/path/pre-mcp.db
python3 scripts/mcp/migrate-character-authoring.py --database /absolute/path/database.db --backup /private/path/pre-character-authoring.db
npm run db:generate
npm run build
sudo -n systemctl restart engui-studio.service
systemctl status engui-studio.service --no-pager
```

First rehearse on a consistent SQLite copy. The migration is additive and checksum-tracked; rerunning it is a no-op. Existing gallery duplicates are retained with their media: only the oldest active source/bucket membership receives the canonical unique key, and other legacy rows retain NULL keys. No original is deleted or relocated. Application save uses the same unique membership boundary thereafter.

All new content entities join workspace guards/deletion inventory. Composite plan/batch relationships enforce matching workspace IDs. Review source identifiers deliberately survive deletion of the source so a missing reference remains reportable. Workspace deletion revokes credentials and fences queued variants; unresolved provider acceptance blocks final deletion until reconciled. Shared Default LoRAs remain untouched.

Build and test staging must set `ENGUI_ISOLATED_VALIDATION=1`. No paid provider validation is allowed without an explicit owner instruction. Keep the previous serving build and the pre-migration backup. Source changes do not configure an OpenClaw MCP connection.

## Rollback and uncertain acceptance

Disable admission (`ENGUI_MCP_ENABLED=0`) and revoke relevant credentials to stop new dispatch. Keep the existing supervisor running for accepted jobs. Inspect unknown variants and local Job/provider receipts before stopping the worker or restoring an older build. A recorded remote ID is evidence for reconciliation; absence of one is not proof that the provider did not accept the request. Never turn an unknown variant back into a queued generation.

If no work has been submitted, restoring the prior build is safe after disabling admission. Leave the additive schema in place. Once paid work exists, do not restore an old database over accepted jobs and do not drop receipt/variant tables. Rollback never deletes generated originals.

## Original v1 delivery evidence (historical, before Claude ingress and authoring)

- 68 focused tests passed, including 27 database-backed MCP integration scenarios and existing image/Gallery/RunPod regressions.
- Built Next.js HTTP endpoint passed official SDK initialization/discovery, context/model reads, actual image content, wrong-workspace rejection and token revocation using a copied database and synthetic media. The fixture credential was revoked and the temporary server stopped.
- Migration rehearsal preserved all 51 existing table counts and all 10,170 original gallery identifiers/hashes/URLs; repeated migration was a no-op and SQLite integrity was valid.
- Final production build passed. Production service is active; /, /m/create and /m/gallery return 200, unauthenticated /api/mcp returns 401.
- Admission is enabled via /etc/systemd/system/engui-studio.service.d/90-mcp.conf. Non-loopback hosts remain unconfigured until a future connection request. Production MCP credential and batch counts are both zero.
- No OpenClaw/agent connection was configured and no paid generation, helper inference or Studio Session run was launched.
- Repository-wide TypeScript checking still reports pre-existing unrelated errors; the new MCP modules, shared gallery service and changed provider path have no remaining focused diagnostics. The production build follows the existing repository configuration.
- Previous build: /home/engui/engui-runs/engui-mcp-20261111/previous.next. Consistent database backup: production-before-mcp.db in the same private run directory. Do not restore that database over any subsequently accepted work.


## Character authoring delivery (ENGUI-589, 2026-11-11)

The server is now v1.1.0 with 23 tools; the owner has confirmed Claude connection on the isolated standard-HTTPS ingress. Authoring uses the existing curate scope and token. Read [the authoring guide](engui-mcp-character-authoring.md) for partial edits, optimistic revisions, history and wardrobe semantics.

71 focused tests and production build passed. Copied-database HTTP SDK authoring checks passed; public production validation performed only discovery and context reads, with 23 tools and the expected Fairy Tale workspace. No production characters, versions or generation batches were created during validation. Additive migration002 preserved existing rows; backup and previous build are retained in /home/engui/engui-runs/engui-mcp-authoring-20261111/.

## MCP 1.2.0 prompt capabilities (ENGUI-602)

25 tools (15 for read-only credentials). Startup instructions point to `engui_get_prompt_guide` and the equivalent `engui://guides/prompts` resource; `engui_list_wildcards` provides active workspace keys without writes. See [prompt guide](engui-mcp-prompt-guide.md). Character tags use the same resolver as Create, with frozen provenance and stale-source checks. Explicit-tag mode does not prepend primary identity/outfit. Historical unresolved-tag plans require fresh preparation; untagged plans retain compatibility. No schema or token changes. Reconnect clients to refresh discovery.

## MCP 2.0 generation contract
engui_prepare_generation no longer accepts characterId, characterVersionId or outfitId. Use a plain prompt or inline Character tags; the default framing is custom with no prefix. Reconnect clients to refresh discovery. New plan snapshots use schemaVersion2; saved legacy snapshots/receipts are not migrated. Concept review still accepts an explicit characterId independently. See [prompt guide](engui-mcp-prompt-guide.md).

## MCP 2.2 original artifacts (ENGUI-608)

27 tools, including read-scoped `engui_download_artifact`. Generation/model scope is unchanged. `GET/HEAD /api/mcp/artifacts/<capability>` streams an exact owned local original without putting base64 in tool responses. The MCP preview remains bounded. A strictly validated source selector, workspace-owned record, safe local file handle and SHA-256/length binding prevent arbitrary paths, outbound fetching and stale substitution. No schema migration or long-lived credential change.

Capability payload v1 is HMAC-SHA256 authenticated with a domain-separated existing credential secret hash; it binds credential, workspace, source, original SHA-256/length and expiry (at most600seconds, capped by credential expiry). The route rechecks credential revocation/scopes/expiry and workspace/source state. URL possession grants read of that exact file until expiry; the long-lived MCP token is never placed in the URL. Optional supplied MCP authority headers must match. Revocation does not retract bytes already downloaded.

Ingress permits only exact bounded GET/HEAD artifact paths alongside the original MCP route. It passes original MIME/length/attachment/ETag headers, streams with backpressure and retains no-store/nosniff. Logs contain route category/status only, never capability path or file bytes. No cookies or arbitrary routing headers are forwarded. Existing rate limits apply to link issuance and file requests. Both application build and `/usr/local/lib/engui-mcp/public-proxy.mjs` must be deployed; preserve both for rollback. UI, public static exposure and inference endpoints are unchanged.

## MCP 2.3 image uploads
`engui_create_upload` (generate scope) creates an exact-file capability for raw PUT `/api/mcp/uploads/<payload.mac>`. `engui_get_upload` (read scope, creating credential only) recovers completion/source. PNG/JPEG/WebP only,25MiB/40MP, declared MIME/length/SHA-256 verified before import. Link TTL <=600s and credential expiry. Files are byte-preserved Draft Gallery imports; no paid inference, auto-enrichment or arbitrary URL fetch. Scope and content are rechecked before immutable-plan start/dispatch. No schema migration: scoped idempotency receipts persist metadata/completion; workspace file registry tracks originals/interrupted writes. Pending tickets consume no disk; completed files follow Gallery/workspace lifecycle. Reusing a retired/deleted source never recreates it.
Public proxy requires the bundled PUT-upload allowlist update; MCP JSON remains128KiB, uploads25MiB, maximum4 simultaneous upload requests. No capability URLs or media bodies in ingress logs. Full generation workflow and agent curl example are in the discoverable prompt guide.

## Krea2 image-to-image (MCP 2.4 / ENGUI-612)

Desktop and MCP now support Krea2 i2i on the existing endpoint. Discover `image_to_image` in `engui_list_models`, supply exactly one uploaded/Gallery/Job source, denoise0..1 (default0.35), steps8/CFG1 defaults and explicit dimensions. Compatible LoRAs remain available. The worker uses a dedicated Krea2 init-image graph and resizes the entire source to the requested dimensions before VAE encoding; no ControlNet, masked edit or identity-preservation guarantee. No additional weights or model cache are used. Mobile has no new mode switch.

Desktop uploaded primary images now persist as workspace-owned IndexedDB draft-media references rather than relying on ephemeral blob URLs; no server import occurs until the existing submission/upload flow requires one. The MCP upload path still imports exact originals into Draft Gallery.

## MCP 2.5 Vibe authoring

Added workspace-bound list/get/create/update/delete/restore Vibe tools. Reads use read scope; writes use existing curate scope, requestKey receipts and fresh expectedRevision. No new credential, schema migration, UI or endpoint changes. Delete is reversible trash, matching UI. Existing vibeId generation remains compatible; description/name changes or deletion invalidate unstarted plans. See the prompt guide for workflow and limits. Reconnect clients to refresh tool discovery.


## MCP 2.6 owner policy (ENGUI-615)
Only owner-approved models can be prepared, started or newly dispatched through MCP. The initial allowlist is z-image/krea2-turbo; Qwen and MaskFlow remain supported adapters but unavailable until explicitly enabled by the owner. Discovery separates enabledByOwner, configured and available, with availabilityReason; health remains unknown (no live GPU probe). Already accepted jobs continue reconciliation and cancellation. No endpoint/UI changes or database migration.

Operator policy is a private JSON file at ~/.config/engui-mcp/operator-policy.json under the service account, optionally overridden by ENGUI_MCP_POLICY_PATH. Shape: {"enabledModels":["z-image","krea2-turbo"],"workspacePreferences":{"<workspace-id>":{"preferredVibeId":"<vibe-id>"}}}. Write atomically. No MCP tool can change this file. Missing default file uses the initial allowlist and no preferences; unreadable/invalid files or missing explicit override fail closed. Policy is reread at preparation/start/dispatch and discovery; updating it requires no restart. A model being configured or an idle worker does not change approval.

Only an exact active designated Vibe gets preferred=true in list/detail. Other records and workspaces omit the field (not false/null/empty recommendation). No fallback to a different Vibe on deletion, no LoRA recommendations, no automatic prompt prefix and no change to frozen snapshots or Vibe editRevision. IDs and deployment-specific preferences stay outside Git. Tests explicitly install isolated operator policies when exercising disabled adapters.
