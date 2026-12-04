# Claude Desktop Maple Mods & Productivity Scripts

面向 **Claude Code Desktop（桌面版）** 的中文效率增强插件、安全钩子与状态栏套件。

## 📦 包含组件

1. **`mods/maple-desk`（「小枫叶 · 工作台」右侧面板）**
   - **成品页**：自动追踪本对话内 Write/Edit/Send/Bash 产生的交付文件（带图片/视频/PDF 缩略图与一键访达/引用）
   - **知识库页**：支持 Obsidian Vault 目录树 / 最近 / 标签 / 全文检索 / 双链与内联图片预览，支持排除隐私目录
   - **整理页**：扫描待清理临时文件（两步确认移入废纸篓）及笔记断链/孤立/待复核体检
2. **`mods/status-band`（Svg 圆角单行状态栏）**
   - 上下文进度圆点（70% 橙 / 85% 红三层级配色）、缓存命中与过期倒计时、单轮耗时、逐级收缩单行排版
   - 内置 `/status-band`（开关状态栏）与 `/用量 [天数]`（中文用量日报表）
3. **`mods-vendor-fork/savvy-progress`（MIT Fork）**
   - 基于 [`johnnyvizz/claude-kit`](https://github.com/johnnyvizz/claude-kit) `savvy-progress` 改造，追加中文面板、主会话 `update_plan` 进度跟随及无清单兜底条
4. **`scripts/`（辅助钩子与脚本）**
   - `guard-bash.sh`：`PreToolUse(Bash)` 危险命令（`rm -rf /`、`git push -f` 等）中文拦截钩子
   - `ccusage-zh`：调用全局 `ccusage` 输出对齐中文表格
   - `optional/usage-fetch.py`：**可选** macOS 实时额度查询脚本（见下方安全说明）

---

## 🚀 安装与启用

### 1. 加载插件目录
在 `~/.claude/settings.json` 中设置 `CLAUDE_CODE_PLUGIN_DIRS`：
```json
{
  "env": {
    "CLAUDE_CODE_PLUGIN_DIRS": "/path/to/mods/maple-desk:/path/to/mods/status-band:/path/to/mods-vendor-fork/savvy-progress"
  }
}
```
重新开启一个 Claude Desktop 会话即可生效。

### 2. 配置 `maple-desk` 知识库路径（可选）
若 iCloud 中仅有一个 Obsidian Vault，会自动识别；否则可通过 `~/.claude/maple-desk.json` 指定：
```json
{
  "vaultPath": "~/Library/Mobile Documents/iCloud~md~obsidian/Documents/YourVault",
  "vaultName": "YourVault",
  "privatePrefix": "Private"
}
```

### 3. 启用脚本与安全钩子
```bash
mkdir -p ~/.claude/scripts
cp scripts/guard-bash.sh scripts/ccusage-zh ~/.claude/scripts/
chmod +x ~/.claude/scripts/guard-bash.sh ~/.claude/scripts/ccusage-zh
```
在 `~/.claude/settings.json` 的 `hooks.PreToolUse` 中接入 `guard-bash.sh`（匹配器 `"Bash"`）。

---

## ⚠️ `scripts/optional/usage-fetch.py` 安全与合规说明（可选）

- 默认不强依赖该脚本：若你没有复制 `usage-fetch.py` 到 `~/.claude/scripts/`，`status-band` 会仅使用 Claude 引擎自身返回的读数。
- 如需获取带小数的 5h/7d 实时额度，可自行把 `scripts/optional/usage-fetch.py` 复制到 `~/.claude/scripts/`。**请注意**：该脚本仅适用于 macOS 桌面版，会通过 `security` 读取 Keychain 中的 `Claude Safe Storage` 并解密本地 `oauth:tokenCacheV2`（令牌仅在内存使用、仅请求 `api.anthropic.com` 且不刷新、不打印、不落盘），依赖非公开接口，未来客户端升级或接口变更随时可能失效，请自行评估后再决定是否启用。

## 📄 License

本仓库自研代码采用 [MIT License](LICENSE)；第三方改版保留原仓库 MIT 版权，详见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
