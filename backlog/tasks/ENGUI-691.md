---
id: ENGUI-691
title: Persistent common Mobile video sound preference with LTX audible by default
status: Done
---

Request: LTX sound enabled by default; mute/unmute applies to all videos.

## Delivered

- Mobile phone/tablet Jobs, Gallery, details, Create preview, Carousel/Flow/TikTok share a browser-wide sound preference.
- LTX defaults to audible until a manual choice. Manual on/off overrides every model and persists across navigation, close/reopen, reload and browser tabs.
- Native mute/zero-volume controls update the same preference. Sound toggles are synchronous in the user gesture, keep the same DOM player/time and preserve an intentional pause.
- Blocked audible autoplay does not silently mute or overwrite the preference; existing play/retry gestures remain available.
- Desktop/MCP unchanged. Gallery and Jobs propagate existing model metadata; no database or provider changes.
- Includes the preceding ENGUI-690 sound button as a direct dependency, without unrelated dirty changes.

## Validation and release

- 126 focused tests passed; scoped lint has zero errors; production build succeeded.
- Eight Chromium/WebKit phone/tablet Jobs/Gallery cases passed both before and after deployment; include mixed-model sound, native controls, reopen/reload, cross-surface preference and phone rotation. Two cases additionally exercise TikTok.
- Chromium uses synthetic H264/AAC MP4; Linux WebKit uses synthetic VP8/Vorbis because this build lacks H264/AAC decoding. Physical iOS not tested.
- Build: `o4TQ6g_ag-TZN5VbA6iCe`; rollback: `rlMrtvLGVanmOh4I_05pA`.
- Service active; `/`, `/m/create`, `/m/gallery`, `/m/jobs` return 200. No active work during restart, production data untouched, no paid generation or user-media inspection.
- Evidence: `/home/engui/engui-runs/engui-691-20261228`.
