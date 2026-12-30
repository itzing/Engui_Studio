# I2V Gallery tag search

The shared reference-image picker supports Desktop and Mobile, including WAN22, LTX-2.5 and Wan Animate.

- Search is tags-only, with no Text mode. It reuses Gallery autocomplete and indexed search with the current workspace, all buckets, images only and no Trash. Choose a suggestion, then press Search/Enter. Multiple bare tags require all tags, as in Gallery. Clear search restores the unfiltered list.
- Results retain virtualized pagination. Filter changes reset scroll and invalidate earlier requests.
- Indexed lists omit source prompts. Selecting an image fetches its workspace-scoped details once, then original bytes, preserving source model/seed/prompt provenance. Searching never submits generation.
- MCP tools and ordinary Gallery behavior are unchanged. Validation uses synthetic fixtures only.
