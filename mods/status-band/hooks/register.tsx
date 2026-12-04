import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { Turn } from '../types'

const last = atom({ plugin: 'status-band', key: 'last' } as const, null)
const isHidden = atom({ plugin: 'status-band', key: 'isHidden' } as const, false)
const baseline = atom({ plugin: 'status-band', key: 'baseline' } as const, {})
const frame = atom({ plugin: 'status-band', key: 'frame' } as const, 0)

const DOTS = 12
const TICK_MS = 250

// 圆点：实心中等圆点 ⏺ 往前填，没填的是空心圆圈 ⚬；12 个，所有圆点一样大，没有单独放大的圆头
// 薄荷配色，方向为青绿 → 绿 → 黄绿；用量 ≥85% 换成黄 → 橙 → 红的警示色
// 三个层级：绿（低于 70%）→ 黄（70% 起）→ 红（85% 起），每层自己一段渐变，圆点和百分比随层级变色
const GREEN = ['#19a7a0', '#3ecf8e', '#8fe06f']
const YELLOW = ['#d9e04a', '#ffd166', '#ffb040']
const RED = ['#ff8a4c', '#ee5253', '#d63031']
const tierStops = (pct: number): string[] => (pct >= 85 ? RED : pct >= 70 ? YELLOW : GREEN)
const WARN = '#ffb040'
const DANGER = '#ee5253'
const OK = '#3ecf8e'

const MIN = 60 * 1000
const HOUR = 60 * MIN

const LIMIT_NAMES: Record<string, string> = {
  five_hour: '5h',
  seven_day: '7d',
  spend_limit: '花费',
}

const pad2 = (n: number): string => String(n).padStart(2, '0')

// 额度重置时间：24 小时内显示“18:10”，更远显示“12/7 05:00”；已过期或没有就不显示
const fmtReset = (iso: string | undefined, nowMs: number): string | undefined => {
  if (!iso) return undefined
  const t = Date.parse(iso)
  if (!Number.isFinite(t) || t <= nowMs) return undefined
  const d = new Date(t)
  const hm = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`
  return t - nowMs < 24 * HOUR ? hm : `${d.getMonth() + 1}/${d.getDate()} ${hm}`
}

// 上下文的具体数字：84K、1M
const fmtTok = (n: number): string => {
  if (n >= 1e6) return `${(n / 1e6).toFixed(1).replace(/\.0$/, '')}M`
  return `${Math.round(n / 1000)}K`
}

// 缓存剩余时间：两分钟以上显示“52分”，不到两分钟显示“95秒”
const fmtLeft = (ms: number): string => (ms >= 2 * MIN ? `${Math.ceil(ms / MIN)}分` : `${Math.max(0, Math.ceil(ms / 1000))}秒`)

// 缓存快到期变色：1 小时的缓存剩不到 10 分钟变橙、不到 3 分钟变红；5 分钟的缓存剩不到 2 分钟变橙、不到 1 分钟变红
const leftColor = (ms: number, ttl: number): string => {
  const isShort = ttl <= 5 * MIN
  if (ms <= (isShort ? MIN : 3 * MIN)) return DANGER
  if (ms <= (isShort ? 2 * MIN : 10 * MIN)) return WARN
  return OK
}

// 上下文快满变色：70% 以上变橙，85% 以上变红
const ctxColor = (pct: number): string => (pct >= 85 ? DANGER : pct >= 70 ? WARN : OK)

const TAGBG = 'rgba(127,127,127,0.28)'
// 分组底色：不用边框（边框会把状态栏撑成三行高），每组一块很淡的底色，保持单行
const TILE = 'rgba(127,127,127,0.12)'
const hex = (s: string): [number, number, number] => [
  parseInt(s.slice(1, 3), 16),
  parseInt(s.slice(3, 5), 16),
  parseInt(s.slice(5, 7), 16),
]
const mixc = (a: [number, number, number], b: [number, number, number], t: number): [number, number, number] => [
  Math.round(a[0] + (b[0] - a[0]) * t),
  Math.round(a[1] + (b[1] - a[1]) * t),
  Math.round(a[2] + (b[2] - a[2]) * t),
]
const toHex = (c: [number, number, number]): string => '#' + c.map(v => v.toString(16).padStart(2, '0')).join('')
const cellColor = (i: number, stops: string[], n: number = DOTS): string => {
  const t = n > 1 ? i / (n - 1) : 0
  const a = hex(stops[0] ?? OK)
  const b = hex(stops[1] ?? OK)
  const c = hex(stops[2] ?? OK)
  return toHex(t < 0.5 ? mixc(a, b, t * 2) : mixc(b, c, (t - 0.5) * 2))
}

// ---- 桌面版：整条状态栏画成一张 Svg（圆角底块、按像素排版，不靠字符数粗估） ----
const FONT = "-apple-system,BlinkMacSystemFont,'SF Pro Text','PingFang SC','Segoe UI',sans-serif"
const FS = 12.5
const BAND_H = 24
const DOT_STEP = 9
const DOT_R = 3.4
const PAD = 8
const TILE_GAP = 6
const SEG_GAP = 5
const emOf = (ch: string): number =>
  ch === '↻'
    ? 0.95
    : /[⺀-￿]/.test(ch)
      ? 1
      : /[0-9+]/.test(ch)
        ? 0.6
        : ch === '%'
          ? 0.84
          : /[\s.,:;·|/!il()[\]]/.test(ch)
            ? 0.3
            : /[A-Z]/.test(ch)
              ? 0.68
              : 0.55
const textPx = (t: string, size: number = FS): number => Array.from(t).reduce((n, ch) => n + emOf(ch) * size, 0)
const esc = (t: string): string => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
type Seg = { kind: 'text'; text: string; fill?: string } | { kind: 'tag'; text: string } | { kind: 'dots'; colors: (string | null)[] }
const segW = (g: Seg): number =>
  g.kind === 'dots' ? g.colors.length * DOT_STEP - (DOT_STEP - DOT_R * 2) : g.kind === 'tag' ? textPx(g.text, 11.5) + 10 : textPx(g.text)
const tileW = (segs: Seg[]): number => PAD * 2 + segs.reduce((n, g) => n + segW(g), 0) + SEG_GAP * Math.max(0, segs.length - 1)
const rowW = (tiles: Seg[][]): number => tiles.reduce((n, t) => n + tileW(t), 0) + TILE_GAP * Math.max(0, tiles.length - 1)
const tilesBody = (tiles: Seg[][]): { body: string; width: number } => {
  const cy = BAND_H / 2
  const out: string[] = []
  let x = 0
  for (const segs of tiles) {
    const tw = tileW(segs)
    out.push(`<rect class="sbd-tile" x="${x.toFixed(1)}" y="1" width="${tw.toFixed(1)}" height="${BAND_H - 2}" rx="7"/>`)
    let sx = x + PAD
    for (const g of segs) {
      const w = segW(g)
      if (g.kind === 'text') {
        // textLength 把每段文字钉在估算宽度上，估算误差只体现为极细的字距差，不会挤压或留白
        out.push(
          `<text x="${sx.toFixed(1)}" y="${cy + 4.4}" textLength="${w.toFixed(1)}" lengthAdjust="spacing"${g.fill ? ` fill="${g.fill}"` : ' class="sbd-m"'}>${esc(g.text)}</text>`,
        )
      } else if (g.kind === 'tag') {
        out.push(`<rect class="sbd-tag" x="${sx.toFixed(1)}" y="${cy - 8}" width="${w.toFixed(1)}" height="16" rx="4"/>`)
        out.push(`<text class="sbd-tg" x="${(sx + w / 2).toFixed(1)}" y="${cy + 4}" text-anchor="middle" font-size="11.5">${esc(g.text)}</text>`)
      } else {
        g.colors.forEach((c, i) => {
          const cx = (sx + DOT_R + i * DOT_STEP).toFixed(1)
          out.push(c ? `<circle cx="${cx}" cy="${cy}" r="${DOT_R}" fill="${c}"/>` : `<circle class="sbd-ring" cx="${cx}" cy="${cy}" r="${DOT_R - 0.6}"/>`)
        })
      }
      sx += w + SEG_GAP
    }
    x += tw + TILE_GAP
  }
  return { body: out.join(''), width: Math.max(1, Math.ceil(x - TILE_GAP)) }
}
const SVG_STYLE =
  `.sbd text{font-family:${FONT};font-size:${FS}px;font-variant-numeric:tabular-nums}` +
  '.sbd-tile{fill:rgba(127,127,127,.13)}.sbd-tag{fill:rgba(127,127,127,.26)}.sbd-m{fill:#6e6e6e}.sbd-tg{fill:#3a3a3a}' +
  '.sbd-ring{fill:none;stroke:#8a8a8a;stroke-width:1.1;opacity:.75}' +
  '@media (prefers-color-scheme: dark){.sbd-m{fill:#9b9b9b}.sbd-tg{fill:#e8e8e8}.sbd-ring{stroke:#8f8f8f}}'

export const register: Register = (on, options) => {
  const liveUsageEnabled = options?.enableLiveUsage !== false
  let startedAt = 0
  let tools = 0
  let isRunning = false
  let tickCount = 0
  // 缓存：最近一次读写缓存的时刻，和这批缓存的有效期（观察到的都是 1 小时）
  let cacheTouchedAt = 0
  let cacheTtl = HOUR
  // 平滑生长：每条进度的“当前显示值”向目标值靠拢，没追上之前节拍不停
  const shown: Record<string, number> = {}
  let isAnimating = true
  // 直连账号额度接口的读数（精确到小数）；取不到或超过 150 秒没更新就退回引擎读数
  type Live = { at: number; isApi: boolean; windows: Record<string, { pct: number; resetsAt?: string }> }
  let live: Live | undefined
  // 引擎读数的时刻：每次主会话回复后引擎测量一次，谁更新就用谁
  let engineAt = 0
  let isFetching = false
  // 回合结束后立刻补取一次
  let wantFetch = false
  // 诊断：最近一次取数失败的原因（成功后清空），显示在状态栏末尾
  let liveErr = ''

  on('session.start', async ($, e, next) => {
    const started = await next(e)
    await $.command.register({
      name: 'status-band',
      description: '显示或隐藏输入框上方的状态栏（点 × 关掉后用它重新打开）',
    })
    await $.command.register({
      name: '用量',
      description: '显示近几天的 Claude Code 用量（中文表格，默认 7 天，例如 /用量 30）',
    })
    // 动效和倒计时的节拍：任务运行或进度条在生长时每 250 毫秒走一次；
    // 空闲时只为缓存倒计时走：剩不到 3 分钟每秒一次，其余每 20 秒一次，已过期不再走。
    $.clock.every(TICK_MS, () => {
      void (async () => {
        tickCount += 1
        // 每 10 秒问一次共享缓存（脚本内最多每 20 秒打一次接口，所有会话共用一份）
        if (!isFetching && (wantFetch || tickCount % 40 === 1) && !(await read($, isHidden))) {
          const force = wantFetch
          wantFetch = false
          isFetching = true
          try {
            const home = (await $.env.get('HOME')) ?? ''
            const script = `${home}/.claude/scripts/usage-fetch.py`
            if (!liveUsageEnabled || !(await $.fs.exists(script).catch(() => false))) {
              isFetching = false
              return
            }
            const r = await $.process.run(['python3', '-I', script, ...(force ? ['--force'] : [])], { timeoutMs: 30000 })
            const j = r.exitCode === 0 ? JSON.parse(r.stdout.trim().split('\n').pop() ?? '{}') : undefined
            if (j?.ok) {
              const windows: Record<string, { pct: number; resetsAt?: string }> = {}
              for (const k of ['five_hour', 'seven_day']) {
                if (j[k] && Number.isFinite(j[k].pct)) windows[k] = { pct: j[k].pct, resetsAt: j[k].resets_at }
              }
              live = { at: Number.isFinite(j.at) ? j.at : await $.clock.now(), isApi: j.src === 'api', windows }
              liveErr = ''
              await update($, frame, (f: number) => (f + 1) % 100000)
            }
            else liveErr = r.exitCode !== 0 ? `退出码${r.exitCode} ${(r.stderr || '').slice(0, 60)}` : `脚本:${String(j?.error ?? r.stdout).slice(0, 60)}`
          } catch (err) {
            // 取不到就保持旧读数，显示时按过期退回引擎读数
            liveErr = `异常:${String((err as Error)?.message ?? err).slice(0, 60)}`
          } finally {
            isFetching = false
          }
        }
        let redraw = isRunning || isAnimating
        if (!redraw && cacheTouchedAt > 0) {
          const left = cacheTouchedAt + cacheTtl - (await $.clock.now())
          const every = left <= 0 ? 0 : left < 3 * MIN ? 4 : 80
          redraw = every > 0 && tickCount % every === 0
        }
        // 空闲时也每 20 秒重绘一次，额度窗口到点重置、读数变化都能及时反映
        if (!redraw) redraw = tickCount % 80 === 0
        if (!redraw) return
        if (await read($, isHidden)) return
        await update($, frame, (f: number) => (f + 1) % 100000)
      })()
    })
    return started
  })

  on('command.run', { command: 'status-band' }, async ($, e) => {
    const wasHidden = await read($, isHidden)
    await update($, isHidden, () => !wasHidden)
    return { text: wasHidden ? '状态栏已显示。' : '状态栏已隐藏。' }
  })

  // /用量 [天数]：调用已有的中文用量脚本，把表格直接显示在对话里
  on('command.run', { command: '用量' }, async ($, e) => {
    const asked = Number.parseInt((e.args ?? '').trim(), 10)
    const days = Number.isFinite(asked) ? Math.max(1, Math.min(90, asked)) : 7
    const home = (await $.env.get('HOME')) ?? ''
    const result = await $.process.run(['python3', `${home}/.claude/scripts/ccusage-zh`, String(days)], { timeoutMs: 60000 })
    if (result.exitCode !== 0) {
      return { text: `用量查询失败：${(result.stderr || result.stdout).slice(0, 300)}` }
    }
    return { text: result.stdout.trim() || '这段时间没有 Claude Code 用量记录' }
  })

  // 额度读数一变（整数点移动、窗口出现或消失）就立刻重绘，不等下一个节拍
  on('session.measure', async ($, e, next) => {
    if (e.rateLimits.length > 0) {
      engineAt = await $.clock.now()
      // 把这条最新的引擎读数推进共享缓存，其他会话 10 秒内就能同步
      const body: Record<string, { pct: number; resets_at?: string }> = {}
      for (const l of e.rateLimits) {
        if (l.kind === 'five_hour' || l.kind === 'seven_day') body[l.kind] = { pct: l.percentUsed, resets_at: l.resetsAt }
      }
      try {
        const home = (await $.env.get('HOME')) ?? ''
        const script = `${home}/.claude/scripts/usage-fetch.py`
        if (liveUsageEnabled && (await $.fs.exists(script).catch(() => false))) {
          await $.process.run(['python3', '-I', script, '--push'], { stdin: JSON.stringify(body), timeoutMs: 10000 })
        }
      } catch {
        // 推送失败不影响显示
      }
    }
    if (!(await read($, isHidden))) await update($, frame, (f: number) => (f + 1) % 100000)
    return next(e)
  })

  on('prompt.submit', async ($, e, next) => {
    startedAt = await $.clock.now()
    tools = 0
    isRunning = true
    return next(e)
  })

  on('tool.call', ($, e, next) => {
    tools += 1
    return next(e)
  })

  // 主会话每发出一次模型请求，缓存就被读或写一次，有效期从这一刻重新算
  on('turn.step', async function* ($, e, next) {
    const result = yield* next(e)
    const u = result.usage
    if (!e.agentId && u && (u.cache_read_input_tokens > 0 || u.cache_creation_input_tokens > 0)) {
      cacheTouchedAt = await $.clock.now()
      if ((u.ephemeral_1h_input_tokens ?? 0) > 0) cacheTtl = HOUR
      else if ((u.ephemeral_5m_input_tokens ?? 0) > 0) cacheTtl = 5 * MIN
    }
    return result
  })

  on('turn.complete', async ($, e, next) => {
    isRunning = false
    wantFetch = true
    const seconds = startedAt > 0 ? Math.round(((await $.clock.now()) - startedAt) / 1000) : 0
    // 缓存命中率 = 缓存读取 ÷（缓存读取 + 缓存写入 + 新输入）；这一轮没有请求时不显示
    let cache: number | undefined
    if (e.usage) {
      const u = e.usage
      const all = u.cache_read_input_tokens + u.cache_creation_input_tokens + u.input_tokens
      cache = all > 0 ? (u.cache_read_input_tokens / all) * 100 : undefined
      // 重载后还没记到请求时刻时，用这一轮结束的时刻兜底
      if (!e.agentId && cacheTouchedAt === 0 && (u.cache_read_input_tokens > 0 || u.cache_creation_input_tokens > 0)) {
        cacheTouchedAt = await $.clock.now()
      }
    }
    const turn: Turn = { seconds, tools, cache }
    await update($, last, () => turn)

    if (seconds >= 15) {
      $.ui.toast(`任务完成，用时 ${seconds} 秒，调用工具 ${tools} 次`)
    }

    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey || (await read($, isHidden))) {
      return next(e)
    }

    const usage = await $.session.usage()
    const turn = await read($, last)
    const base = await read($, baseline)
    await read($, frame) // 读一下帧计数，让每次计时器跳动都触发重绘
    const nowMs = await $.clock.now()
    const ui = $.ui.resolve(e)
    const { Box, Button, Text } = ui
    const isWorking = e.props.isWorking

    type Meter = { label: string; pct: number; precise?: boolean; spent?: number; reset?: string; detail?: { text: string; color: string } }
    const meters: Meter[] = []

    if (usage.context.percent !== undefined) {
      // 具体数字：已用 / 总容量，快满时变色
      const used = usage.context.tokens
      const detail =
        used !== undefined && usage.context.window > 0
          ? { text: `${fmtTok(used)}/${fmtTok(usage.context.window)}`, color: ctxColor(usage.context.percent) }
          : undefined
      meters.push({ label: '', pct: usage.context.percent, detail })
    }
    // 窗口已过重置时刻：读数是上一个窗口的旧值，按 0 显示，等下次回复带来新读数
    // 真实读数新鲜（150 秒内）就覆盖引擎读数
    // 两种读数取更新的：接口读数（含其他会话推送）比引擎读数新就用接口的，否则用引擎的
    // 引擎读数只有整数：接口读数更新，或和引擎读数差不到 1 个点（同一个值的精确版）就用接口的
    const fresh: Record<string, { pct: number; resetsAt?: string }> = {}
    if (live && nowMs - live.at < 300_000) {
      for (const l of usage.rateLimits) {
        const w = live.windows[l.kind]
        if (w && (live.at >= engineAt || Math.abs(w.pct - l.percentUsed) < 1)) fresh[l.kind] = w
      }
    }
    const merged = usage.rateLimits.map(l => {
      const f = fresh[l.kind]
      return f ? { ...l, percentUsed: f.pct, resetsAt: f.resetsAt ?? l.resetsAt } : l
    })
    for (const k of Object.keys(fresh)) {
      const f = fresh[k]
      if (f && !merged.some(l => l.kind === k)) merged.push({ kind: k, percentUsed: f.pct, resetsAt: f.resetsAt })
    }
    const effective = merged.map(l => {
      const t = l.resetsAt ? Date.parse(l.resetsAt) : NaN
      const isStale = Number.isFinite(t) && t <= nowMs && l.kind !== 'spend_limit'
      return { ...l, percentUsed: isStale ? 0 : l.percentUsed, resetsAt: isStale ? undefined : l.resetsAt }
    })
    for (const limit of effective) {
      const start = base[limit.kind]
      const spent = start === undefined ? 0 : Math.max(0, limit.percentUsed - start)
      meters.push({
        label: LIMIT_NAMES[limit.kind] ?? limit.kind,
        pct: limit.percentUsed,
        precise: fresh[limit.kind] !== undefined && live?.isApi === true,
        spent,
        reset: fmtReset(limit.resetsAt, nowMs),
      })
    }

    // 首次看到额度时记下起点，用来算“本会话消耗了多少额度”；窗口重置（读数低于起点）时起点跟着归位
    const missing = effective.filter(l => {
      const st = base[l.kind]
      return st === undefined || l.percentUsed < st
    })
    if (missing.length > 0) {
      void update($, baseline, (b: Record<string, number>) => {
        const merged: Record<string, number> = { ...b }
        for (const l of missing) merged[l.kind] = l.percentUsed
        return merged
      })
    }

    if (meters.length === 0 && !turn) {
      return next(e)
    }

    // 运行中显示实时用时和工具次数，空闲时显示上一轮的
    const seconds = isWorking && startedAt > 0 ? Math.max(0, Math.round((nowMs - startedAt) / 1000)) : turn?.seconds
    const toolCount = isWorking ? tools : turn?.tools

    // 缓存剩余时间倒计时
    const cacheLeftMs = cacheTouchedAt > 0 ? cacheTouchedAt + cacheTtl - nowMs : undefined

    // 平滑生长：每次重绘向目标走 40%，差距小于 0.3 就到位
    let moving = false
    const shownMeters = meters.map(m => {
      const target = Math.max(0, Math.min(100, m.pct))
      const cur = shown[m.label] ?? target
      const diff = target - cur
      const nextVal = Math.abs(diff) < 0.3 ? target : cur + diff * 0.4
      if (nextVal !== target) moving = true
      shown[m.label] = nextVal
      return { ...m, value: nextVal, target }
    })
    isAnimating = moving

    // 单行自适应：始终排成一行不换行，窗口变窄就逐级收缩——
    // 先把圆点从 12 个减到 6 个，再依次收起「用时、上下文数字、缓存、重置时刻、本会话消耗」，最后圆点减到 3 个
    const cols = e.props.bodyColumns ?? 80
    const GAP = 2
    // 字符宽度：中日韩字符占 2 格
    const w = (t: string): number => Array.from(t).reduce((n, ch) => n + ((ch.codePointAt(0) ?? 0) > 0x2e80 ? 2 : 1), 0)
    const pctOf = (m: { value: number; precise?: boolean }): string => `${m.precise ? m.value.toFixed(1) : Math.round(m.value)}%`.padStart(5)
    const cacheTxt =
      turn?.cache !== undefined || cacheLeftMs !== undefined
        ? `缓存 ${turn?.cache !== undefined ? `${Math.round(turn.cache)}%` : ''}${
            cacheLeftMs !== undefined ? `${turn?.cache !== undefined ? ' · ' : ''}${cacheLeftMs <= 0 ? '已过期' : `剩${fmtLeft(cacheLeftMs)}`}` : ''
          }`
        : ''
    const timeTxt = seconds !== undefined ? `${seconds}秒${toolCount !== undefined ? ` · ${toolCount}工具` : ''}` : ''

    type Plan = { dots: number; spent: boolean; time: boolean; detail: boolean; cache: boolean; reset: boolean }
    const measure = (pl: Plan): number => {
      let total = 0
      let items = 0
      for (const m of shownMeters) {
        total +=
          (m.label ? m.label.length + 3 : 0) +
          4 +
          pl.dots +
          1 +
          5 +
          (pl.detail && m.detail ? 1 + w(m.detail.text) : 0) +
          (pl.spent && m.spent !== undefined ? 1 + w(`+${m.spent.toFixed(1)}`) : 0) +
          (pl.reset && m.reset ? 2 + w(m.reset) : 0)
        items += 1
      }
      if (pl.cache && cacheTxt) (total += w(cacheTxt) + 4), (items += 1)
      if (pl.time && timeTxt) (total += w(timeTxt) + 4), (items += 1)
      total += 3 // ×
      items += 1
      return total + GAP * (items - 1) + 3
    }
    const stages: Plan[] = []
    const MAX_DOTS = 10 // 圆点够用就不再增多，多出来的空间留给文字信息
    const full: Plan = { dots: MAX_DOTS, spent: true, time: true, detail: true, cache: true, reset: true }
    for (let d = MAX_DOTS; d >= 6; d--) stages.push({ ...full, dots: d })
    const drops: (keyof Plan)[] = ['time', 'detail', 'cache', 'reset', 'spent']
    const cur: Plan = { ...full, dots: 6 }
    for (const k of drops) {
      ;(cur as Record<string, number | boolean>)[k] = false
      stages.push({ ...cur })
    }
    for (let d = 5; d >= 3; d--) stages.push({ ...cur, dots: d })
    // 校准：两张不同宽度的截图都实测到，界面里字符实际占的宽度约是“列数”估算的 1/1.27（拉丁字符、数字偏窄），取 1.25 并留少量余量
    const budget = cols * 1.25
    const plan: Plan = stages.find(pl => measure(pl) <= budget) ?? { ...cur, dots: 3 }
    const dots = plan.dots

    // 桌面版：按像素排版，一张 Svg 画完所有分组；空间按实测 1 列 ≈ 8.8 像素估，减去 × 的位置
    if (e.surface !== 'terminal' && 'Svg' in ui) {
      const { Svg } = ui
      const tilesFor = (pl: Plan): Seg[][] => {
        const tiles: Seg[][] = []
        for (const m of shownMeters) {
          const filled = Math.round((m.value / 100) * pl.dots)
          const stops = tierStops(m.target)
          const segs: Seg[] = []
          if (m.label) segs.push({ kind: 'tag', text: m.label })
          segs.push({ kind: 'dots', colors: Array.from({ length: pl.dots }, (_, i) => (i < filled ? cellColor(i, stops, pl.dots) : null)) })
          segs.push({ kind: 'text', text: pctOf(m).trim(), fill: cellColor(Math.max(0, filled - 1), stops, pl.dots) })
          if (pl.detail && m.detail) segs.push({ kind: 'text', text: m.detail.text, fill: m.detail.color })
          if (pl.spent && m.spent !== undefined) segs.push({ kind: 'text', text: `+${m.spent.toFixed(1)}` })
          if (pl.reset && m.reset) segs.push({ kind: 'text', text: `↻${m.reset}` })
          tiles.push(segs)
        }
        if (pl.cache && cacheTxt) {
          const segs: Seg[] = [{ kind: 'text', text: '缓存' }]
          if (turn?.cache !== undefined) {
            segs.push({ kind: 'text', text: `${Math.round(turn.cache)}%`, fill: turn.cache >= 80 ? OK : turn.cache >= 50 ? WARN : DANGER })
          }
          if (cacheLeftMs !== undefined) {
            if (turn?.cache !== undefined) segs.push({ kind: 'text', text: '·' })
            segs.push(
              cacheLeftMs <= 0
                ? { kind: 'text', text: '已过期', fill: DANGER }
                : { kind: 'text', text: `剩${fmtLeft(cacheLeftMs)}`, fill: leftColor(cacheLeftMs, cacheTtl) },
            )
          }
          tiles.push(segs)
        }
        if (pl.time && timeTxt) tiles.push([{ kind: 'text', text: timeTxt }])
        return tiles
      }
      // 可用宽度：列数是「整列宽度的格数 − 5」，实测 79 列 ≈ 704px，即每格约 8.38px；再减去 × 约 30px
      // （试过把多种排法画进一张图让 CSS 按实际宽度挑：桌面版把 SVG 当图片画，查询拿不到真实宽度，行不通）
      const availPx = Math.max(160, (cols + 5) * 8.38 - 30)
      const fits = (pl: Plan): boolean => rowW(tilesFor(pl)) <= availPx
      const pxStages: Plan[] = []
      for (let d = MAX_DOTS; d >= 4; d--) pxStages.push({ ...full, dots: d })
      pxStages.push(...stages.filter(pl => pl.dots <= 6).map(pl => ({ ...pl, dots: Math.min(pl.dots, 4) })))
      const pxPlan: Plan = { ...(pxStages.find(fits) ?? { ...cur, dots: 3 }) }
      // 先保信息、再保圆点；收起的项目里，空间还够放的再逐个补回来
      for (const k of ['spent', 'reset', 'cache', 'detail', 'time'] as const) {
        if (!pxPlan[k]) {
          pxPlan[k] = true
          if (!fits(pxPlan)) pxPlan[k] = false
        }
      }
      const tiles = tilesFor(pxPlan)
      const { body, width } = tilesBody(tiles)
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" class="sbd" width="${width}" height="${BAND_H}" viewBox="0 0 ${width} ${BAND_H}"><style>${SVG_STYLE}</style>${body}</svg>`
      const alt = tiles.map(t => t.map(g => (g.kind === 'dots' ? '' : g.text)).filter(Boolean).join(' ')).join('，')
      return (
        <Box flexDirection="column">
          <Box flexDirection="row" alignItems="center" columnGap="xs">
            <Svg source={svg} alt={alt} width={width} height={BAND_H} />
            <Button key="hide" label="×" plain onPress={() => update($, isHidden, () => true)} />
          </Box>
          {liveErr ? <Text color="red" dimColor>实时取数失败：{liveErr}</Text> : null}
        </Box>
      )
    }

    const meterCells = shownMeters.map(m => {
      const filled = Math.round((m.value / 100) * dots)
      const stops = tierStops(m.target)
      const tipColor = cellColor(Math.max(0, filled - 1), stops, dots)
      return (
        <Box key={m.label || 'ctx'} backgroundColor={TILE} paddingX="xs" flexShrink={0}>
        <Text>
          {m.label ? <Text backgroundColor={TAGBG}>{`\u00a0${m.label}\u00a0`}</Text> : null}
          {m.label ? <Text>{'\u00a0'}</Text> : null}
          {Array.from({ length: dots }, (_, i) =>
            i < filled ? (
              <Text key={String(i)} color={cellColor(i, stops, dots)}>
                ⏺
              </Text>
            ) : (
              <Text key={String(i)} dimColor>
                ⚬
              </Text>
            ),
          )}
          <Text color={tipColor}> {pctOf(m)}</Text>
          {plan.detail && m.detail ? <Text color={m.detail.color}> {m.detail.text}</Text> : null}
          {plan.spent && m.spent !== undefined ? <Text dimColor> +{m.spent.toFixed(1)}</Text> : null}
          {plan.reset && m.reset ? <Text dimColor> ↻{m.reset}</Text> : null}
        </Text>
        </Box>
      )
    })

    return (
      <Box flexDirection="column">
        <Box columnGap="sm" alignItems="center">
          {meterCells}
          {plan.cache && cacheTxt ? (
            <Box key="cache" backgroundColor={TILE} paddingX="xs" flexShrink={0}>
            <Text>
              <Text dimColor>缓存 </Text>
              {turn?.cache !== undefined ? (
                <Text color={turn.cache >= 80 ? OK : turn.cache >= 50 ? WARN : DANGER}>{Math.round(turn.cache)}%</Text>
              ) : null}
              {cacheLeftMs !== undefined ? (
                <Text>
                  {turn?.cache !== undefined ? <Text dimColor> · </Text> : null}
                  {cacheLeftMs <= 0 ? (
                    <Text color={DANGER}>已过期</Text>
                  ) : (
                    <Text color={leftColor(cacheLeftMs, cacheTtl)}>剩{fmtLeft(cacheLeftMs)}</Text>
                  )}
                </Text>
              ) : null}
            </Text>
            </Box>
          ) : null}
          {plan.time && timeTxt ? (
            <Box key="time" backgroundColor={TILE} paddingX="xs" flexShrink={0}>
              <Text dimColor>{timeTxt}</Text>
            </Box>
          ) : null}
          <Button key="hide" label="×" plain onPress={() => update($, isHidden, () => true)} />
        </Box>
        {liveErr ? <Text color="red" dimColor>实时取数失败：{liveErr}</Text> : null}
      </Box>
    )
  })
}
