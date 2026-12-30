# I2V Gallery tag search

The shared reference-image picker supports Desktop and Mobile, including WAN22, LTX-2.5 and Wan Animate.

- Search is tags-only, with no Text mode. It reuses Gallery autocomplete and indexed search with the current workspace, all buckets, images only and no Trash. Choose a suggestion, then press Search/Enter. Multiple bare tags require all tags, as in Gallery. Clear search restores the unfiltered list.
- Results retain virtualized pagination. Filter changes reset scroll and invalidate earlier requests.
- Indexed lists omit source prompts. Selecting an image fetches its workspace-scoped details once, then original bytes, preserving source model/seed/prompt provenance. Searching never submits generation.
- MCP tools and ordinary Gallery behavior are unchanged. Validation uses synthetic fixtures only.

## Last picker position

The picker remembers only the latest submitted tag query and successful image selection, per workspace in this browser. Reopening or reloading returns to that image at the saved viewport offset using its ID, even if newer results were inserted. Desktop and Mobile use the same behavior; changing viewport width restores by the current grid layout.

Every explicit search (including the same tags again or Clear) resets to the start and forgets the previous image anchor. There is no per-query position history. Cancelling without another successful pick does not replace the anchor. If the selected image was removed or no longer matches, the picker returns to the first results. Missing/corrupt/unavailable browser storage does not prevent normal selection. No MCP changes.
