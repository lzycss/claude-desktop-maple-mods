# 🍁 Claude Desktop Maple Mods & Productivity Scripts (`claude-desktop-maple-mods`)

> 专为 **Claude Code Desktop（桌面版）** 设计的中文效率增强套件：提供输入栏上方实时上下文/额度/缓存监控状态条、分段任务进度与像素螃蟹分身面板、侧栏成品与 Obsidian 知识库工作台，以及高危 Bash 命令中文拦截钩子。

---

## 📸 界面效果展示（Screenshots）

### 1. `status-band` — 输入栏上方单行实时状态条
> 由插件在 Claude Code 测试引擎下生成真实 SVG，分别使用 `prefers-color-scheme: dark` 与 `light` 原生媒体查询渲染。展示 54% 安全绿、75% 警告橙、89% 红线预警、缓存有效期倒计时及窄栏自适应短标签。

![status-band 深浅双模式真实 SVG 展示](docs/images/status-band-showcase.png)

### 2. `savvy-progress`（汉化增强版）— 进度条与像素螃蟹小队面板
> 由改造后的 `savvy-progress` 插件生成真实 SVG，并经本地 `crabs.ts` 增强：不同职责的子智能体穿戴对应帽饰道具（起草/读者/合规/探索），同一任务下的协作者共享同一蟹壳色群，完成任务后切换为眨眼挥钳动画。

![savvy-progress 进度条与像素螃蟹小队侧栏](docs/images/savvy-progress-and-crabs.png)

### 3. `maple-desk` — 小枫叶右侧工作台（成品 / 知识库 / 整理）
> 使用脱离个人隐私的虚构 Mock 知识库与示例对话记录，通过 `claude plugin test` 挂载真实 React 组件树渲染的三视图。

![maple-desk 工作台三视图](docs/images/maple-desk-panel.png)

---

## 📦 包含组件与解决的痛点

| 目录 | 名称 | 核心能力 |
| --- | --- | --- |
| [`mods/status-band`](mods/status-band) | **状态栏插件** | 在输入框上方用单行胶囊显示：当前上下文 `used/window`（≥70% 变橙、≥85% 变红）、5h/7d 限额与重置时刻、Prompt Cache 命中率与剩余有效期倒计时、单轮工具次数；宽/窄窗口自适应缩放；内置 `/status-band` 开关和 `/用量 [天数]` 中文表格指令 |
| [`mods/maple-desk`](mods/maple-desk) | **小枫叶工作台** | 桌面版右侧 Dock 面板：**① 成品**（自动汇总当前对话 Write/Send/命令产出的文档图片，生成缩略图并区分交付与过程文件）；**② 知识库**（Obsidian 目录浏览、全文检索、按章节发送至输入框、自动排除隐私前缀目录）；**③ 整理**（断链/孤立/需复核笔记体检 + 临时文件安全移入废纸篓） |
| [`mods-vendor-fork/savvy-progress`](mods-vendor-fork/savvy-progress) | **进度与螃蟹小队** | 基于 [`johnnyvizz/claude-kit`](https://github.com/johnnyvizz/claude-kit) (MIT) 汉化改造：支持自动跟随主会话 `update_plan`、无规划多工具兜底进度条、中文模型/档位徽章与多色多装扮像素螃蟹分身，`✕` 关闭后下轮新任务自动恢复 |
| [`scripts/guard-bash.sh`](scripts/guard-bash.sh) | **Bash 安全拦截钩子** | 在 `PreToolUse(Bash)` 阶段以退出码 `2` 实时阻断 `rm -rf /`、`sudo rm`、`git push -f`（放行 `--force-with-lease`）、`mkfs` / `diskutil erase`、`dd` 写盘、`curl \| sh`、`chmod -R 777` 等高危指令并给出明确中文提示 |
| [`scripts/ccusage-zh`](scripts/ccusage-zh) | **中文用量月报脚本** | 封装开源 `ccusage` CLI，将近 N 天（默认 7 天）每日模型消耗格式化为对齐整齐的中文日报表 |
| [`scripts/optional/usage-fetch.py`](scripts/optional/usage-fetch.py) | **高精度额度获取（可选）** | 通过 `claude-safe-storage` 辅助获取精确到 0.1% 的 5h/7d 额度缓存，默认**完全可选**，未安装时 `status-band` 自动平滑退回 Claude 引擎自身整数读数 |

---

## 🛠️ 快速安装与验证

### 环境准备
- 已安装 **Claude Desktop（Claude Code 桌面端）**（包含内置插件校验与测试运行时 `claude plugin validate` / `claude plugin test`）。
- 如需查看 `maple-desk` 文档/图片缩略图与执行安全钩子，系统建议具备 macOS `jq`、`qlmanage` / `sips`（macOS 自带）及可选全局 `ccusage`（`npm i -g ccusage`）。

### 第一步：克隆仓库并校验

```bash
git clone https://github.com/lzycss/claude-desktop-maple-mods.git
cd claude-desktop-maple-mods

# 若希望直接本地体验完整插件校验（示例路径，可按自己系统安装位置替换）
CLAUDE_BIN="/Applications/Claude.app/Contents/Helpers/claude" # 或通过 desktop 内置 cli
"$CLAUDE_BIN" plugin validate mods/maple-desk
"$CLAUDE_BIN" plugin test mods/maple-desk
"$CLAUDE_BIN" plugin test mods/status-band
"$CLAUDE_BIN" plugin test mods-vendor-fork/savvy-progress
```

### 第二步：在 Claude Desktop 中挂载三个插件

编辑 `~/.claude/settings.json`，在 `env.CLAUDE_CODE_PLUGIN_DIRS` 中按冒号分隔加入三个插件目录的**绝对路径**：

```json
{
  "env": {
    "CLAUDE_CODE_PLUGIN_DIRS": "/你的路径/claude-desktop-maple-mods/mods/maple-desk:/你的路径/claude-desktop-maple-mods/mods/status-band:/你的路径/claude-desktop-maple-mods/mods-vendor-fork/savvy-progress"
  }
}
```

### 第三步：配置 `maple-desk`（可选）

- 如果你的 iCloud 目录 `~/Library/Mobile Documents/iCloud~md~obsidian/Documents/` 下**恰好只有一个** Obsidian Vault，`maple-desk` 会自动探测，无需任何配置。
- 若有多个库或自定义路径，可通过环境变量 `MAPLE_DESK_VAULT`，或在插件设置 / 新建 `~/.claude/maple-desk.json` 配置：

```json
{
  "vaultPath": "~/Library/Mobile Documents/iCloud~md~obsidian/Documents/YourVault",
  "vaultName": "YourVault",
  "privatePrefix": "Private"
}
```

> 🔧 **窗口聚焦小工具编译说明（可选）**：原仓库在清理发布前已移除预编译二进制。如需让 `maple-desk` 的顶部聚焦/跳转更丝滑，可在 `mods/maple-desk/tools/` 下运行 `./build.sh`（需要 Xcode CLT）即时用系统 `swiftc` 在本地编译辅助工具。

### 第四步：接入命令与 Bash 安全钩子

```bash
mkdir -p ~/.claude/scripts
cp scripts/guard-bash.sh scripts/ccusage-zh ~/.claude/scripts/
chmod +x ~/.claude/scripts/guard-bash.sh ~/.claude/scripts/ccusage-zh
```

在 `~/.claude/settings.json` 中挂载安全拦截钩子：

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Bash",
        "hooks": [
          {
            "type": "command",
            "command": "\"$HOME/.claude/scripts/guard-bash.sh\"",
            "timeout": 5
          }
        ]
      }
    ]
  }
}
```

重启或新开一个 Claude 会话，即可在输入框上方看到 `status-band` 与 `savvy-progress` 进度条，在右侧或面板切换栏打开「小枫叶工作台」，在对话框内直接输入 `/用量 7` 查看消费明细。

---

## ⚠️ 可选组件 `usage-fetch.py` 隐私与兼容性声明

- **非必需**：如果你不需要小数点级别（如 `42.6%`）的 5h/7d 实时额度显示，**无需安装** [`scripts/optional/usage-fetch.py`](scripts/optional/usage-fetch.py)，`status-band` 会自动且稳定地展示主引擎返回的整数水位。
- **工作原理与风险提示**：仅限 macOS 桌面端，该脚本需要用户自主复制至 `~/.claude/scripts/usage-fetch.py`。运行时会调用 `security` 读取 Keychain 中的 `Claude Safe Storage` 来解密客户端本地持久化缓存 `oauth:tokenCacheV2`，随后仅向官方 `api.anthropic.com` 发起额度查询（不写入磁盘、不刷新令牌、不打印敏感凭证）。因其依赖客户端内部缓存格式与未公开统计接口，软件更新后随时可能变化，启用前请知悉并自行评估。

---

## 📄 开源协议与致谢

- 本仓库原创源码（`mods/maple-desk`、`mods/status-band`、`scripts/`）采用 [MIT License](LICENSE) 开源。
- `mods-vendor-fork/savvy-progress/` 基于 [`johnnyvizz/claude-kit`](https://github.com/johnnyvizz/claude-kit) 在 MIT 协议下进行中文适配与扩展改造，保留原仓库全部版权与许可文件，详情见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

**相关配套项目**：[antigravity-maple-theme](https://github.com/lzycss/antigravity-maple-theme) · [xiaofengye-pet](https://github.com/lzycss/xiaofengye-pet) · [obsidian-daily-widgets](https://github.com/lzycss/obsidian-daily-widgets)
