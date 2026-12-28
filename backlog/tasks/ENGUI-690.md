---
id: ENGUI-690
title: Enable sound in Mobile fullscreen video playback
status: Done
created_date: '2026-12-28'
labels: [video, audio, mobile, bug]
---

Owner16010 reports LTX output is audible on Desktop but silent on Mobile.
The shared Mobile Jobs/Gallery fullscreen player hardcodes muted autoplay.
Add an explicit accessible sound toggle, using a synchronous user gesture to
unmute without restarting the clip. Keep muted initial autoplay, native control
state synchronization, persistent player/navigation and landscape recovery.
Desktop and MCP are unchanged. No model/provider or generated file changes.

Validate with synthetic media and Chromium/WebKit. Do not inspect owner media,
run paid generation, change schemas or include unrelated uncommitted changes.
Guard deployment, retain one rollback, then clean disposable artifacts.

## Results
- Added accessible Unmute video / Mute video button to the Mobile fullscreen
  player used by Jobs and Gallery, including tablets. Initial autoplay remains
  muted. Unmute is synchronous in the user gesture, without reloading/seeking;
  intentional pause is retained and a browser-induced pause can resume.
- Native mute/volume controls stay synchronized. Audio choice survives source
  navigation and rotation; reopening resets to muted autoplay. Desktop/MCP,
  Carousel/TikTok and the separate tablet Create preview are unchanged.
- Five new regression cases fail on baseline;39 focused tests pass. Scoped lint
  and isolated production build pass.8 Chromium/WebKit phone/tablet Jobs/Gallery
  cases pass in both preview and production, including real fixture playback,
  mute/unmute, native sync, retained element/position, source navigation,
  landscape, user-paused behavior and reset on reopening.
- Chromium used H264/AAC MP4. Installed Linux WebKit lacks H264/AAC codecs,
  so its control/lifecycle cases used equivalent synthetic VP8/Vorbis WebM.
  This is not a physical iOS-device or Safari AAC-codec verification.
- Deployed build rlMrtvLGVanmOh4I_05pA after zero-active-work guard; four pages
  HTTP200, service active.1800 unrelated baseline files unchanged. No migration,
  settings/provider changes, real owner-media inspection or paid generation.
- Sole rollback TNEv_VVQwgyX6y3igwNcy retained with source backup. Disposed
  preview/build/testDB and older rollback after process/open-file/mount checks;
  reclaimed505.12MiB,399.30GiB free. Production databases/uploads untouched.
- Audit /home/engui/engui-runs/engui-690-20261228. Prior dirty work preserved;
  task-only patch saved. No commit/push performed for this bug report.
