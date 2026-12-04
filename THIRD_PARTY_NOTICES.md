# Third-Party Notices

1. **savvy-progress** (`johnnyvizz/claude-kit`)
   - License: MIT License (`Copyright (c) johnnyvizz`)
   - Upstream: https://github.com/johnnyvizz/claude-kit/tree/main/plugins/savvy-progress
   - Local Fork Modifications (`mods-vendor-fork/savvy-progress/`):
     - Added Chinese interface labels and model/effort badge display
     - Added automatic progress tracking for main-session `update_plan` tool calls and fallback tool-activity bar
     - Improved `✕` dismiss behavior so subsequent tasks re-enable the bar automatically

2. **ccusage**
   - `scripts/ccusage-zh` invokes the external `ccusage` CLI to format daily token & cost usage into a Chinese aligned table.
