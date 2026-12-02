# Create Video: Add prompt (ENGUI-633)

## Decision
Compose at the shared submission boundary, not by editing the textarea. A UI-only concatenation would miss MCP and make Reuse ambiguous. The saved source prompt is historical image-generation metadata, not a fresh description. Prefer its resolved text and never reroll its wildcard/Character expressions. Resolve only the video prompt for the new run.

## Surfaces
- Desktop/mobile/tablet: Add prompt, off by default, stored per workspace/model draft. Show for image-capable video models. Missing source/prompt produces an error before creating a job.
- MCP: new engui_prepare_video for WAN22 image-to-video; one variant, owned Gallery/job image, addPrompt defaults false. Uses existing immutable plan/start/status/cancel pipeline. No additional image-model approval or T2V adapter.
- Uploaded files without saved generation metadata cannot supply a historical prompt; use unchecked generation. No vision/helper calls.

## Implementation
Preserve inputVideoPrompt/addPrompt in options and strip the stored prefix on Reuse through metadata, not text heuristics. Reset snapshot on local replacement/removal; Gallery selection replaces rather than merges provenance. Freeze MCP source bytes and prompt metadata, check orientation and invalidate stale plans. Preserve completed videos as Drafts and expose original download via existing artifacts.

## Verification and release
Targeted desktop/mobile component tests, backend composition/reuse tests, MCP protocol and encrypted provider-dispatch integration on an isolated database. No real inference. Build in staging, retain previous build, wait for safe idle window and restart. Restore previous build/policy if smoke fails.

## Released
Deployed 2026-12-02 from `368e65f`; 116 UI/backend/reuse tests plus 96 MCP integration tests passed. Live discovery confirms WAN22 and addPrompt. No paid inference used for verification. Readbacks and rollback artifacts: `/home/engui/engui-runs/engui-633-20261202`.
