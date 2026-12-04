# status-band

`status-band` renders a compact single-line status bar above the prompt input in Claude Code Desktop using crisp rounded SVG tiles (and plain text fallback in terminal mode).

## Features

- Context window usage bar with progressive green/orange/red color tiers (thresholds at 70% and 85%) and exact token capacity display
- Prompt cache hit rate and expiration countdown timer based on the latest cache read/write timestamps
- Real-time turn duration and tool call counter with responsive step-down layout across narrow split windows
- `/status-band` command to toggle visibility and `/用量 [days]` command backed by `ccusage-zh`
- Optional macOS live 5-hour / 7-day quota sync when `~/.claude/scripts/usage-fetch.py` is installed (controlled via `userConfig.enableLiveUsage`)
