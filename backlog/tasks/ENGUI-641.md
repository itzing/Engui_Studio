---
id: ENGUI-641
title: Protected RunPod Qwen3 helper with Local switching and Mobile tag comparison
status: Done
assignee: [OpenClaw]
created_date: '2026-12-13'
labels: [runpod, helpers, mobile, tagging, security]
---

Owner15409 authorizes full implementation/deployment of agreed plan. Qwen3-VL-32B Instruct Abliterated Q8 plus F16 projector, one multimodal endpoint serving both general Text/Vision Helper and Mobile Details manual tag comparison. Retain independent Local/RunPod provider selection and all local models. No MCP extension, Desktop tag UI, bulk tagging or automatic paid fallback.

## Plan
- Reuse existing AES-GCM v1 transport and job/attempt/model binding; encrypt instructions, tags, prompts, media and responses. No plaintext fallback or sensitive logs.
- Build pinned model, projector and runtime into worker image. Flex min0/max1, 80 GB GPU. No startup downloads or persistent weight volume.
- Durable remote attempt lifecycle, status/cancellation, recovery and ciphertext cleanup; no automatic resubmit after uncertain acceptance.
- Add backend provider and independent helper settings plus cloud model in Mobile comparison. Preserve local behavior and saved previews.
- Synthetic English-only contract/security/lifecycle/UI tests and live technical smoke. Owner alone assesses real results; never inspect owner content or dictionary.
- Commit/push, isolated build, guarded deployment, metadata health, keep one known-good rollback and clean disposable artifacts.

## Acceptance
- Both helpers switch Local/RunPod without reinstall; no silent cloud fallback.
- Cloud model manually selectable/compareable in Mobile Details; never writes asset tags.
- Transport fails closed, no data leakage through status/logs/errors, requests scoped and idempotent.
- Restart/cancel do not silently create extra paid jobs; cleanup covers success/failure/cancel.


## Completion (2026-12-13)
- Production source `449d4845085fd68a7cb70f4410c663e9e0986486`, build `XJ_89QO7Z9MpOo4dT-ZLY`; additive `helper_runs` migration. Mobile pages/static bundle and both non-generating helper health routes return 200.
- Dedicated endpoint `cqrzof1vmszzal`, A100 80 GB pool, min0/max1, idle5s; no model volume/startup downloads. Existing Text and Vision provider selections remain `local`. Endpoint mapping configured; Local/RunPod can be selected independently.
- Immutable image `itzing/engui-qwen3-helper@sha256:a14ba6e7a6d3f18d668a488dbd29d26bad772d05fe9b8a5fb6db286927bc3f7a`; anonymous pull/revision/no-baked-secrets metadata verified. Image CI [49157167908](https://github.com/itzing/Engui_Studio/actions/runs/49157167908) passed (source `2165efe6`). Initial CUDA stub-link issue corrected in build stage only.
- 92 focused Vitest cases across eight files, eight Python protocol cases, actual Node/Python encrypted-envelope interoperability, synthetic Chromium and WebKit checks passed. Scoped lint has no errors. Whole-repo TypeScript check still has pre-existing unrelated diagnostics; not claimed globally clean.
- Live English-only encrypted synthetic text, geometric-image/JSON and 8000-character/JSON requests completed. No response contents persisted or inspected. First queue/initialization delay 784610ms (~13.1min); worker inference measured separately: 128ms / 746ms / 3426ms for these tiny technical fixtures, not a quality/performance benchmark of owner workloads. Ciphertext input removed.
- General Text/Vision helper integration and Mobile Details comparison only. No Desktop tagging UI/MCP/bulk-tagging or automatic paid fallback. Owner alone judges real quality.
- One rollback remains at `/home/engui/engui-runs/engui-641-20261213/previous.next`; DB backup retained. Old rollback, disposable staging and failed partial model download removed; about 479GiB free. No local models/services/settings replaced.
- Technical receipts: `/home/engui/engui-runs/engui-641-20261213/{deployment.json,remote-smoke-journal.json,cleanup.json}` and workspace `runs/engui-641-cloud/`.
