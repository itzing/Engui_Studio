# Flow video autoplay recovery (ENGUI-699)

Mobile Mixed, Mobile Classic and Desktop Flow use an owned video element with bounded automatic recovery. Flow pause still stops navigation only; videos continue playing. Non-Flow viewers/TikTok keep their intentional-pause policies.

The previous implementation retried a rejected start primarily during the next user gesture; its per-slot successful-play guard also prevented recovery after a browser interruption. New Flow slots recover from both without needing a separate tap. Retries are bounded to five attempts per interruption; no source reload, seek-to-zero or unbounded polling. Hidden/disposed/ended/error media are not restarted.

Audible autoplay is still controlled by the browser. Flow first honors the saved/model-default sound setting. If the browser rejects it with NotAllowedError, only that player temporarily mutes and starts automatically. This fallback never writes the global sound preference. A subsequent gesture restores the requested sound; the global sound toggle still affects every mobile video. Other failures do not silently mute.

Scope: shared Flow UI, Mobile and Desktop. No MCP, database, provider, RunPod or generation changes. Synthetic regression/browser tests only. Rollback: restore the single previous production build and scoped source backup.
