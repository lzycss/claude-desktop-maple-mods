# maple-desk (小枫叶 · 工作台)

`maple-desk` is a persistent right-hand sidecar workbench plugin for Claude Code Desktop. It tracks deliverables generated in the current conversation (with image/video/PDF thumbnails, Finder reveal, and prompt reference insertion), provides an Obsidian knowledge base browser (tree/recent/tags, full-text search, wiki-links, inline images, and health checks for broken links and orphan notes), and offers two-step trash confirmation for temporary files.

## Configuration

Configure your Obsidian vault via any of the following methods (auto-detects automatically if you have a single iCloud Obsidian vault):

1. Plugin `userConfig`: `vaultPath`, `vaultName`, and `privatePrefix`
2. Environment variable: `MAPLE_DESK_VAULT`
3. Local JSON file `~/.claude/maple-desk.json`:
   ```json
   {
     "vaultPath": "~/Library/Mobile Documents/iCloud~md~obsidian/Documents/YourVault",
     "vaultName": "YourVault",
     "privatePrefix": "Private"
   }
   ```

Run `/maple-desk` (optionally followed by `成品`, `知识库`, `整理`, or a search keyword) to open or switch tabs.
