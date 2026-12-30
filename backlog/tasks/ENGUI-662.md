# ENGUI-662 — Protected LTX-2.5 Across All Surfaces

Status: Done — deployed 2026-12-28

Owner15731 authorized Desktop, Mobile and MCP; owner15971 resumed the deferred task with accepted-access Hugging Face credentials. Standard text/image-to-video with audio; no Blender/control-video extension.

Delivered a separate ltx25 model and private baked-weight RunPod endpoint, protected request/source/result transport, optional image input on Desktop/Mobile, dedicated engui_prepare_ltx25_video and existing MCP selection workflow. Other models/policies retained.

Validation:21 focused app tests;9 final worker tests;2/2 real protected GPU video+audio proofs;4/4 production Chromium/WebKit Desktop/Mobile synthetic scenarios; live MCP discovery/availability and five HTTP200 health checks. No schema migration; one prior build retained for rollback. Exact performance figures and bounded-smoke limitations: docs/ltx25-secure-integration.md.

Build: c1JTRpatSspFD2CrWd5rV
Endpoint: 7nuu6clc7hea6k (BLACKWELL_96, min0/max1, no pinned region).

Existing uncommitted production659–688 state preserved; no aggregate commit/push. Task-only patch and deployment/verification receipts retained locally.
