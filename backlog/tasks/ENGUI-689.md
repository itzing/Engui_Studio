---
id: ENGUI-689
title: Choose I2V source images from Gallery
status: Done
created_date: '2026-12-28'
labels: [video, gallery, desktop, mobile]
---

Owner16000 requests choosing an I2V starting image from Gallery in addition to
upload and drag-and-drop. Reuse the existing workspace-scoped virtualized image
picker on every visible video image input, including WAN22 and LTX-2.5. Preserve
original image loading, source provenance, prompt/settings and Wan Animate.
Desktop and Mobile; MCP already supports Gallery inputs, no MCP API changes.

Validate synthetic selection, search/pagination, original-file submission,
upload/drop regressions, Chromium/WebKit desktop/mobile. No real generation or
owner-media inspection. Preserve prior uncommitted changes. Guarded production
build/restart; retain one rollback and clean disposable artifacts.

## Results
- Shared Gallery picker enabled for every visible video image input, including
  WAN22 and LTX-2.5. Workspace-scoped images only, no Trash; existing search,
  virtualized pagination, original-file loading and provenance retained.
- Upload/drop remain available; choosing or cancelling Gallery does not replace
  the user's prompt/settings or open the operating-system file picker.
- 78 focused tests pass. Task-only patch also passes four selection/pagination
  regressions on clean HEAD independently of earlier uncommitted features.
- Chromium/WebKit Desktop/Mobile: 8/8 preview and 8/8 production model/surface
  cases pass, 24 mocked submissions each; search, pagination, cancellation,
  error recovery, original image bytes, upload/drop and source snapshot checked.
  No paid jobs or production media/prompt inspection.
- Production build and scoped lint pass (zero lint errors; existing warnings).
  Four HTTP200 checks and active service. No schema/API/MCP/provider changes.
- Build TNEv_VVQwgyX6y3igwNcy; latest rollback c1JTRpatSspFD2CrWd5rV.
  1855 unrelated source files preserved; prior uncommitted659–688 not bundled.
- Audit: /home/engui/engui-runs/engui-689-20261228.
