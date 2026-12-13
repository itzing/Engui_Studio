---
id: ENGUI-641
title: Protected RunPod Qwen3 helper with Local switching and Mobile tag comparison
status: In Progress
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
