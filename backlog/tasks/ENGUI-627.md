---
id: ENGUI-627
title: Slow Mixed landscape rotation and show complete portrait groups immediately
status: In Progress
created_date: '2026-11-28'
labels: [gallery, carousel, desktop]
---

Owner15178 accepted Mixed layout and requested adjusted timing.

## Acceptance
- Every Mixed landscape item stays visible for four times Next slot before replacement.
- At each portrait block start, display all three items immediately and hold the group for four times Next slot.
- Then replace one portrait at the normal interval, starting left, then center, then right.
- Initial portrait fill does not consume the rotation budget: even one Portrait cycle performs its three replacements after the hold.
- Keep cell timing independent, preserve neighboring media, filters, deduplication, navigation and pause.
- Classic/mobile/MCP unchanged. Verify focused regressions and deploy with rollback; owner does visual acceptance.
