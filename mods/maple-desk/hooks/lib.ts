// 小枫叶工作台：纯函数（解析、检索、格式化）。不碰 $，便于测试。

export let VAULT = ''
export let VAULT_NAME = 'ObsidianVault'
export let PRIVATE_PREFIX = 'Private'

export function configureDesk(opts: {
  vaultPath?: string
  vaultName?: string
  privatePrefix?: string
}): void {
  if (typeof opts.vaultPath === 'string') {
    VAULT = opts.vaultPath.replace(/\/+$/, '')
  }
  if (typeof opts.vaultName === 'string' && opts.vaultName.trim() !== '') {
    VAULT_NAME = opts.vaultName.trim()
  } else if (VAULT !== '') {
    const seg = VAULT.split('/').pop()
    if (seg) VAULT_NAME = seg
  }
  if (typeof opts.privatePrefix === 'string') {
    PRIVATE_PREFIX = opts.privatePrefix.trim()
  }
}

export const MAX_FILE_BYTES = 4 * 1024 * 1024
export const MAX_RECORDS = 500
export const SEND_LIMIT = 6000

export type Delivery = {
  path: string
  at: number
  src: 'write' | 'edit' | 'send' | 'mention' | 'bash'
  sid?: string
}

export type Heading = { level: number; text: string; line: number }

export type Note = {
  path: string // 绝对路径
  rel: string // 相对知识库的路径，含 .md
  key: string // 相对路径去掉 .md（Obsidian 链接写法）
  name: string // 文件名去掉 .md
  dir: string // 所在文件夹（相对，根为 ''）
  title: string
  mtime: number
  updated: string
  status: string
  review: string
  tags: string[]
  headings: Heading[]
  links: string[] // 原始双链目标（已去掉 |别名 #节）
  body: string // 去掉 frontmatter 的正文
}

// ---------- 路径与排除 ----------

export function norm(s: string): string {
  return s.normalize('NFC')
}

/** 相对路径是否落在必须排除的位置：.obsidian、.trash（任意层）与私人目录。 */
export function isExcludedRel(rel: string): boolean {
  const r = norm(rel)
  if (PRIVATE_PREFIX !== '') {
    for (const raw of PRIVATE_PREFIX.split(',')) {
      const p = norm(raw.trim().replace(/^\/+|\/+$/g, ''))
      if (p !== '' && (r === p || r.startsWith(p + '/'))) {
        return true
      }
    }
  }

  return r.split('/').some(seg => seg === '.obsidian' || seg === '.trash')
}

export function baseName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1)
}

export function dirName(path: string): string {
  const i = path.lastIndexOf('/')

  return i < 0 ? '' : path.slice(0, i)
}

export function stripMd(name: string): string {
  return name.replace(/\.md$/i, '')
}

// ---------- frontmatter / 标题 / 双链 ----------

type Meta = Record<string, string | string[]>

function unquote(v: string): string {
  const t = v.trim()
  if (t.length >= 2 && /^(["']).*\1$/.test(t)) {
    return t.slice(1, -1)
  }

  return t
}

function stripComment(v: string): string {
  const t = v.trim()
  if (/^["']/.test(t)) {
    return t
  }

  return t.replace(/\s+#.*$/, '').trim()
}

export function splitFrontmatter(text: string): { meta: Meta; body: string } {
  const t = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n')
  const m = /^---\n([\s\S]*?)\n---[ \t]*(?:\n|$)/.exec(t)
  if (m === null) {
    return { meta: {}, body: t }
  }
  const meta: Meta = {}
  let key: string | undefined
  for (const raw of (m[1] ?? '').split('\n')) {
    if (/^\s*#/.test(raw)) {
      continue
    }
    const item = /^\s+-\s*(.*)$/.exec(raw)
    if (item !== null && key !== undefined) {
      const cur = meta[key]
      const val = unquote(stripComment(item[1] ?? ''))
      meta[key] = Array.isArray(cur) ? [...cur, val] : [val]
      continue
    }
    const kv = /^([^\s:#][^:]*?)\s*:\s*(.*)$/.exec(raw)
    if (kv === null) {
      continue
    }
    key = (kv[1] ?? '').trim()
    const value = stripComment(kv[2] ?? '')
    if (value === '') {
      meta[key] = []
    } else if (/^\[.*\]$/.test(value)) {
      meta[key] = value
        .slice(1, -1)
        .split(/[,，]/)
        .map(s => unquote(s))
        .filter(s => s !== '')
    } else {
      meta[key] = unquote(value)
    }
  }

  return { meta, body: t.slice(m[0].length) }
}

function metaString(meta: Meta, key: string): string {
  const v = meta[key]

  return Array.isArray(v) ? v.join(', ') : (v ?? '')
}

function metaTags(meta: Meta): string[] {
  const v = meta['tags'] ?? meta['tag']
  const list = Array.isArray(v) ? v : (v ?? '').split(/[,，\s]+/)
  const seen = new Set<string>()
  for (const raw of list) {
    const tag = raw.trim().replace(/^#/, '')
    if (tag !== '') {
      seen.add(tag)
    }
  }

  return [...seen]
}

const NON_NOTE = /\.(png|jpe?g|gif|webp|svg|bmp|heic|pdf|mp4|mov|mp3|wav|m4a|base|canvas)$/i

/** `[[a|b]]`、`[[a#节]]`、`[[a^块]]` 都归一到目标 a；图片、附件和纯 `#节` 不算。 */
export function linkTarget(inner: string): string | undefined {
  const t = (inner.split('|')[0] ?? '')
    .replace(/\\$/, '')
    .split('#')[0]!
    .split('^')[0]!
    .trim()
  if (t === '' || NON_NOTE.test(t)) {
    return undefined
  }

  return t.replace(/\.md$/i, '')
}

function plainHeading(s: string): string {
  return s
    .replace(/\[\[([^\]|]*\|)?([^\]]*)\]\]/g, '$2')
    .replace(/[*_`]/g, '')
    .trim()
}

export function parseStructure(body: string): { headings: Heading[]; links: string[] } {
  const headings: Heading[] = []
  const links = new Set<string>()
  let fence: string | undefined
  body.split('\n').forEach((line, i) => {
    const f = /^\s*(`{3,}|~{3,})/.exec(line)
    if (f !== null) {
      const c = (f[1] ?? '')[0]
      fence = fence === undefined ? c : fence === c ? undefined : fence

      return
    }
    if (fence !== undefined) {
      return
    }
    const h = /^(#{1,3})[ \t]+(.+?)[ \t]*#*[ \t]*$/.exec(line)
    if (h !== null) {
      headings.push({ level: (h[1] ?? '').length, text: plainHeading(h[2] ?? ''), line: i })
    }
    for (const m of line.replace(/`[^`]*`/g, '').matchAll(/\[\[([^\]\n]+?)\]\]/g)) {
      const t = linkTarget(m[1] ?? '')
      if (t !== undefined) {
        links.add(t)
      }
    }
  })

  return { headings, links: [...links] }
}

export function parseNote(args: {
  path: string
  rel: string
  mtime: number
  text: string
}): Note {
  const { meta, body } = splitFrontmatter(args.text)
  const { headings, links } = parseStructure(body)
  const name = stripMd(baseName(args.rel))
  const h1 = headings.find(h => h.level === 1)

  return {
    path: args.path,
    rel: args.rel,
    key: stripMd(args.rel),
    name,
    dir: dirName(args.rel),
    title: h1?.text !== undefined && h1.text !== '' ? h1.text : name,
    mtime: args.mtime,
    updated: metaString(meta, 'updated'),
    status: metaString(meta, 'status'),
    review: metaString(meta, 'review'),
    tags: metaTags(meta),
    headings,
    links,
    body,
  }
}

/** 某个标题到下一个同级或更高级标题之前的内容。 */
export function sectionText(note: Note, index: number): string {
  const h = note.headings[index]
  if (h === undefined) {
    return ''
  }
  let end: number | undefined
  for (let j = index + 1; j < note.headings.length; j++) {
    const next = note.headings[j]
    if (next !== undefined && next.level <= h.level) {
      end = next.line

      break
    }
  }

  return note.body.split('\n').slice(h.line, end).join('\n').trim()
}

// ---------- 双链图 ----------

export type Graph = {
  byKey: Map<string, Note>
  byName: Map<string, Note[]>
  byPath: Map<string, Note>
  out: Map<string, string[]> // 笔记路径 -> 已解析出链的笔记路径
  broken: Map<string, string[]> // 笔记路径 -> 找不到的目标
  inbound: Map<string, string[]>
  orphans: Note[]
  linkCount: number
  brokenCount: number
}

export function resolveLink(target: string, g: Pick<Graph, 'byKey' | 'byName'>): Note | undefined {
  const t = norm(target)
    .replace(/^\.?\/+/, '')
    .replace(/\.md$/i, '')
    .toLowerCase()
  const exact = g.byKey.get(t)
  if (exact !== undefined) {
    return exact
  }
  const list = g.byName.get(t.slice(t.lastIndexOf('/') + 1))
  if (list === undefined || list.length === 0) {
    return undefined
  }
  const tail = t.includes('/') ? list.filter(n => norm(n.key).toLowerCase().endsWith('/' + t)) : []
  const pool = tail.length > 0 ? tail : list

  return [...pool].sort((a, b) => a.key.length - b.key.length)[0]
}

/** 指向被排除目录（私人记录）的链接，既不算已连通也不算断链。 */
function pointsToExcluded(target: string): boolean {
  return isExcludedRel(norm(target).replace(/^\.?\/+/, ''))
}

export function buildGraph(notes: Note[]): Graph {
  const byKey = new Map<string, Note>()
  const byName = new Map<string, Note[]>()
  const byPath = new Map<string, Note>()
  for (const n of notes) {
    byKey.set(norm(n.key).toLowerCase(), n)
    byPath.set(n.path, n)
    const nm = norm(n.name).toLowerCase()
    byName.set(nm, [...(byName.get(nm) ?? []), n])
  }
  const out = new Map<string, string[]>()
  const broken = new Map<string, string[]>()
  const inbound = new Map<string, string[]>()
  let linkCount = 0
  let brokenCount = 0
  for (const n of notes) {
    const hits = new Set<string>()
    const lost: string[] = []
    for (const target of n.links) {
      if (pointsToExcluded(target)) {
        continue
      }
      const hit = resolveLink(target, { byKey, byName })
      if (hit === undefined) {
        lost.push(target)
      } else if (hit.path !== n.path) {
        hits.add(hit.path)
      }
    }
    out.set(n.path, [...hits])
    if (lost.length > 0) {
      broken.set(n.path, lost)
    }
    linkCount += hits.size + lost.length
    brokenCount += lost.length
    for (const p of hits) {
      inbound.set(p, [...(inbound.get(p) ?? []), n.path])
    }
  }
  // 孤立：没有任何已连通的入链或出链（只有断链的笔记也算孤立）。
  const orphans = notes.filter(
    n => (out.get(n.path)?.length ?? 0) === 0 && (inbound.get(n.path)?.length ?? 0) === 0,
  )

  return { byKey, byName, byPath, out, broken, inbound, orphans, linkCount, brokenCount }
}

// ---------- 检索 ----------

export type Hit = { note: Note; score: number; snippet: string }

export function search(notes: readonly Note[], query: string): Hit[] {
  const terms = query
    .toLowerCase()
    .split(/\s+/)
    .filter(t => t !== '')
  if (terms.length === 0) {
    return []
  }
  const hits: Hit[] = []
  for (const note of notes) {
    const title = note.title.toLowerCase() + ' ' + note.name.toLowerCase()
    const path = note.rel.toLowerCase()
    const tags = note.tags.join(' ').toLowerCase()
    const body = note.body.toLowerCase()
    let score = 0
    let snippet = ''
    let ok = true
    for (const t of terms) {
      const inTitle = title.includes(t)
      const inTags = tags.includes(t)
      const inPath = path.includes(t)
      const at = body.indexOf(t)
      if (!inTitle && !inTags && !inPath && at < 0) {
        ok = false

        break
      }
      score += (inTitle ? 6 : 0) + (inTags ? 4 : 0) + (inPath ? 3 : 0) + (at >= 0 ? 1 : 0)
      if (at >= 0 && snippet === '') {
        snippet = note.body
          .slice(Math.max(0, at - 20), at + 50)
          .replace(/\s+/g, ' ')
          .trim()
      }
    }
    if (ok) {
      hits.push({ note, score, snippet })
    }
  }

  return hits.sort((a, b) => b.score - a.score || a.note.title.localeCompare(b.note.title))
}

// ---------- 发送给对话的文字 ----------

export function kbMessage(title: string, path: string, content: string): string {
  const cut = content.length > SEND_LIMIT
  const shown = cut
    ? content.slice(0, SEND_LIMIT) +
      `\n\n……（内容过长，已截断：原文共 ${content.length} 字，这里只保留前 ${SEND_LIMIT} 字，完整内容见上面的路径）`
    : content

  return `参考我知识库里的《${title}》（${path}）：\n\n${shown}`
}

/** 发给对话的只放文件路径，不放正文：让 Claude 自己去读这个文件（section 为某一节的标题）。 */
export function kbRefMessage(title: string, path: string, section?: string): string {
  return section === undefined || section === ''
    ? `请阅读我知识库里的这篇笔记《${title}》：\n${path}`
    : `请阅读我知识库里《${title}》的「${section}」这一节（在文件里搜这个小标题）：\n${path}`
}

export function obsidianUrl(rel: string): string {
  return (
    'obsidian://open?vault=' +
    encodeURIComponent(VAULT_NAME) +
    '&file=' +
    encodeURIComponent(stripMd(rel))
  )
}

// ---------- 交付文件 ----------

export type Kind = 'doc' | 'image' | 'video' | 'md' | 'code' | 'other'

export function kindOf(path: string): Kind {
  const ext = (/\.([A-Za-z0-9]+)$/.exec(baseName(path))?.[1] ?? '').toLowerCase()
  if (['docx', 'doc', 'xlsx', 'xls', 'pdf', 'pptx', 'ppt'].includes(ext)) {
    return 'doc'
  }
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'heic', 'bmp'].includes(ext)) {
    return 'image'
  }
  if (['mp4', 'mov', 'mkv', 'avi', 'webm', 'm4v'].includes(ext)) {
    return 'video'
  }
  if (ext === 'md' || ext === 'markdown' || ext === 'txt') {
    return 'md'
  }
  if (['ts', 'tsx', 'js', 'mjs', 'jsx', 'py', 'json', 'html', 'css', 'sh', 'swift', 'yaml', 'yml'].includes(ext)) {
    return 'code'
  }

  return 'other'
}

/** 同一路径合并：保留较新的时间；来源优先用工具记录，其次目录扫描。 */
export function mergeDeliveries(
  base: readonly Delivery[],
  more: readonly Delivery[],
  max = MAX_RECORDS,
): Delivery[] {
  const map = new Map<string, Delivery>()
  for (const d of [...base, ...more]) {
    const k = `${d.sid ?? ''}|${d.path}` // 同一会话里同一路径只留一条
    const cur = map.get(k)
    if (cur === undefined || d.at >= cur.at) {
      map.set(k, d)
    }
  }

  return [...map.values()].sort((a, b) => b.at - a.at).slice(0, max)
}

export function validDeliveries(raw: unknown): Delivery[] {
  if (!Array.isArray(raw)) {
    return []
  }

  return raw.filter(
    (d): d is Delivery =>
      typeof d === 'object' &&
      d !== null &&
      typeof (d as Delivery).path === 'string' &&
      typeof (d as Delivery).at === 'number' &&
      (d as Delivery).src !== ('scan' as Delivery['src']),
  )
}

export function startOfDay(ms: number): number {
  const d = new Date(ms)
  d.setHours(0, 0, 0, 0)

  return d.getTime()
}

export function startOfWeek(ms: number): number {
  const d = new Date(startOfDay(ms))
  const back = (d.getDay() + 6) % 7 // 周一为一周之始

  return d.getTime() - back * 86_400_000
}

const pad = (n: number) => String(n).padStart(2, '0')

export function fmtTime(at: number, now: number): string {
  const d = new Date(at)
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`
  const today = startOfDay(now)
  if (at >= today) {
    return `今天 ${hm}`
  }
  if (at >= today - 86_400_000) {
    return `昨天 ${hm}`
  }
  const md = `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

  return d.getFullYear() === new Date(now).getFullYear()
    ? `${md} ${hm}`
    : `${d.getFullYear()}-${md}`
}

/** 目录简写：家目录写成 ~，过长只留最后两级。 */
export function shortDir(path: string): string {
  const dir = dirName(path).replace(/^\/Users\/[^/]+/, '~')
  const parts = dir.split('/').filter(p => p !== '')
  if (parts.length <= 3) {
    return dir
  }

  return '…/' + parts.slice(-2).join('/')
}

export const SRC_LABEL: Record<Delivery['src'], string> = {
  write: '写入',
  edit: '修改',
  send: '发送',
  mention: '提到',
  bash: '命令',
}

export function dayMs(note: Note): number {
  const t = Date.parse(note.updated)

  return Number.isFinite(t) ? t : note.mtime
}

export function dayText(note: Note): string {
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(note.updated)
  if (m !== null) {
    return m[1] ?? ''
  }
  const d = new Date(note.mtime)

  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

// ---------- 缩略图与图标 ----------

export const THUMB_B64_MAX = 120_000

const IMG_EXT = ['png', 'jpg', 'jpeg', 'webp', 'heic', 'gif']
const VID_EXT = ['mp4', 'mov', 'm4v', 'webm']

export function extOf(path: string): string {
  return (/\.([A-Za-z0-9]+)$/.exec(baseName(path))?.[1] ?? '').toLowerCase()
}

export function thumbKind(path: string): 'image' | 'video' | undefined {
  const ext = extOf(path)

  return IMG_EXT.includes(ext) ? 'image' : VID_EXT.includes(ext) ? 'video' : undefined
}

/** 路径加修改时间的哈希（两个 32 位 FNV-1a 拼起来），做缓存文件名。 */
export function hashKey(text: string): string {
  let a = 0x811c9dc5
  let b = 0x01000193
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    a = Math.imul(a ^ c, 0x01000193) >>> 0
    b = Math.imul(b ^ c, 0x85ebca6b) >>> 0
  }

  return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0')
}

const SVG_NS = 'xmlns="http://www.w3.org/2000/svg"'

/** 缩略图：data URI 放进 <image>，圆角裁切；视频叠一个播放标记。 */
export function thumbSvg(b64: string, isVideo: boolean): string {
  const play = isVideo
    ? '<circle cx="32" cy="32" r="12" fill="#000" fill-opacity="0.55"/><polygon points="28,25 28,39 40,32" fill="#fff"/>'
    : ''

  return (
    `<svg ${SVG_NS} width="64" height="64" viewBox="0 0 64 64">` +
    '<defs><clipPath id="c"><rect width="64" height="64" rx="8"/></clipPath></defs>' +
    `<g clip-path="url(#c)"><image href="data:image/jpeg;base64,${b64}" x="0" y="0" width="64" height="64" preserveAspectRatio="xMidYMid slice"/>${play}</g>` +
    '<rect x="0.5" y="0.5" width="63" height="63" rx="8" fill="none" stroke="#7f7f7f" stroke-opacity="0.3"/></svg>'
  )
}

/** 文件图标：折角的纸，下方写扩展名。 */
export function iconSvg(ext: string, isGone: boolean): string {
  const label = ext.replace(/[^a-z0-9]/gi, '').slice(0, 4).toUpperCase() || 'FILE'
  const ink = isGone ? '#8a8a8a' : '#d97757'

  return (
    `<svg ${SVG_NS} width="64" height="64" viewBox="0 0 64 64">` +
    `<path d="M16 8h22l12 12v36H16z" fill="none" stroke="${ink}" stroke-width="1.5" stroke-linejoin="round"/>` +
    `<path d="M38 8v12h12" fill="none" stroke="${ink}" stroke-width="1.5" stroke-linejoin="round"/>` +
    `<text x="33" y="45" font-size="11" font-family="sans-serif" font-weight="700" text-anchor="middle" fill="${ink}">${label}</text></svg>`
  )
}

export function fmtAgo(at: number, now: number): string {
  const s = Math.max(0, Math.round((now - at) / 1000))
  if (s < 60) {
    return '刚刚'
  }
  if (s < 3600) {
    return `${Math.floor(s / 60)} 分钟前`
  }
  if (s < 86_400 && at >= startOfDay(now)) {
    return `${Math.floor(s / 3600)} 小时前`
  }
  if (at >= startOfDay(now) - 86_400_000) {
    return '昨天'
  }
  const d = new Date(at)

  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

// ---------- 从对话记录里找交付 ----------

/** 一条候选交付：路径（可能是相对的）、时间、来源。 */
export type Found = { path: string; at: number; src: 'write' | 'edit' | 'send' | 'mention' | 'bash' }

const FILE_TOOLS: Record<string, Found['src']> = {
  Write: 'write',
  Edit: 'edit',
  NotebookEdit: 'edit',
  SendUserFile: 'send',
  Artifact: 'send',
}

/** 不算交付的位置：插件和会话自己的内部文件、依赖、缓存。 */
export function isNoisePath(p: string): boolean {
  return (
    /\/\.claude\/(projects|plugins)\//.test(p) ||
    /\/(node_modules|\.git|\.cache|__pycache__)\//.test(p) ||
    /\/memory\/[^/]+\.md$/.test(p) ||
    /\/tasks\/[^/]+\.output$/.test(p)
  )
}

/** 文字里提到的文件路径：Markdown 链接目标和以 / 或 ~/ 开头、带扩展名的路径。 */
export function mentionedPaths(text: string): string[] {
  const out: string[] = []
  for (const m of text.matchAll(/\]\(([^)\s]+)\)/g)) {
    const raw = m[1] ?? ''
    if (/^[a-z]+:/i.test(raw) || raw.startsWith('#')) {
      continue
    }
    let p = raw.replace(/:\d+(-\d+)?$/, '')
    try {
      p = decodeURIComponent(p)
    } catch {
      // 保持原样
    }
    out.push(p)
  }
  for (const m of text.matchAll(/(?:^|[\s`"'（(「：:])((?:~|\/Users)\/[^\s`"'）)」，。；、<>]+\.[A-Za-z0-9]{1,6})/g)) {
    out.push((m[1] ?? '').replace(/[.,:;]+$/, ''))
  }

  return out
}

/** 命令里的绝对路径（含引号里带空格的），只要带扩展名的。 */
export function commandPaths(cmd: string): string[] {
  const out: string[] = []
  for (const m of cmd.matchAll(/["']((?:~|\/)[^"'\n]+?\.[A-Za-z0-9]{1,6})["']/g)) {
    out.push(m[1] ?? '')
  }
  for (const m of cmd.matchAll(/(?:^|[\s=>])((?:~|\/)[^\s"'|;&<>()*$]+\.[A-Za-z0-9]{1,6})(?=$|[\s;|&)])/g)) {
    out.push(m[1] ?? '')
  }

  // cd 到某个绝对目录之后的相对文件名
  const cd = /(?:^|&&|;)\s*cd\s+(?:"([^"]+)"|'([^']+)'|(\S+))/.exec(cmd)
  const dir = cd?.[1] ?? cd?.[2] ?? cd?.[3]
  if (dir !== undefined && (dir.startsWith('/') || dir.startsWith('~'))) {
    const ext = 'md|docx|xlsx|pptx|pdf|png|jpe?g|webp|gif|mp4|mov|wav|mp3|srt|tsx?|m?js|py|json|html|css|txt|xmind|csv'
    const re = new RegExp(`(?:^|[\\s=>'"])((?:\\.\\.?\\/)*[\\w\\-\\u4e00-\\u9fff][\\w.\\-\\/\\u4e00-\\u9fff]*\\.(?:${ext}))(?=$|[\\s;|&)'"])`, 'g')
    for (const m of cmd.matchAll(re)) {
      out.push(joinPath(dir, m[1] ?? ''))
    }
  }

  return [...new Set(out)]
}

function joinPath(dir: string, rel: string): string {
  const parts = `${dir.replace(/\/$/, '')}/${rel}`.split('/')
  const res: string[] = []
  for (const seg of parts) {
    if (seg === '..') {
      res.pop()
    } else if (seg !== '.') {
      res.push(seg)
    }
  }

  return res.join('/')
}

/** 解析一段 JSONL：assistant 消息里的写文件工具调用和正文里提到的路径。 */
export function parseTranscript(lines: readonly string[]): Found[] {
  const found: Found[] = []
  for (const line of lines) {
    if (line.length < 20 || !line.includes('"assistant"')) {
      continue
    }
    let d: unknown
    try {
      d = JSON.parse(line)
    } catch {
      continue
    }
    const rec = d as { type?: string; timestamp?: string; message?: { content?: unknown } }
    if (rec.type !== 'assistant' || !Array.isArray(rec.message?.content)) {
      continue
    }
    const at = Date.parse(rec.timestamp ?? '') || 0
    for (const b of rec.message.content as { type?: string; name?: string; input?: Record<string, unknown>; text?: string }[]) {
      if (b.type === 'tool_use' && b.name !== undefined && b.name in FILE_TOOLS) {
        const src = FILE_TOOLS[b.name] as Found['src']
        const input = b.input ?? {}
        const paths = [input.file_path, input.notebook_path, ...(Array.isArray(input.files) ? input.files : [])]
        for (const p of paths) {
          if (typeof p === 'string' && p !== '') {
            found.push({ path: p, at, src })
          }
        }
      } else if (b.type === 'tool_use' && b.name === 'Bash' && typeof b.input?.command === 'string') {
        // 命令里出现的文件：之后按修改时间判断是不是这条命令产出的
        for (const p of commandPaths(b.input.command)) {
          found.push({ path: p, at, src: 'bash' })
        }
      } else if (b.type === 'text' && typeof b.text === 'string') {
        for (const p of mentionedPaths(b.text)) {
          found.push({ path: p, at, src: 'mention' })
        }
      }
    }
  }

  return found
}

/** 展开 ~ 和相对路径。 */
export function resolvePath(p: string, cwd: string, home: string): string {
  if (p.startsWith('~/')) {
    return home + p.slice(1)
  }

  return p.startsWith('/') ? p : `${cwd.replace(/\/$/, '')}/${p}`
}

// ---------- 新增：体积、时钟、待清理判断 ----------

export function fmtSize(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`
  }
  if (bytes < 1024 * 1024) {
    return `${Math.round(bytes / 1024)} KB`
  }

  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

export function fmtClock(at: number): string {
  if (at <= 0) {
    return ''
  }
  const d = new Date(at)

  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/**
 * 这个文件像不像可以清理的东西。只看名字和位置，返回理由；不像就返回空串。
 * 发给用户的文件在调用处排除，不走这里。
 */
export function cleanupReason(path: string): string {
  const name = baseName(path)
  if (/\.(bak|orig|old|tmp|swp)$/i.test(name) || /\.bak\./i.test(name) || /~$/.test(name)) {
    return '备份副本'
  }
  if (/备份|副本|backup/i.test(name) || /\/(mods-backup|backup|备份)[^/]*\//i.test(path)) {
    return '备份副本'
  }
  if (/\/\.claude\/dev-mods\//.test(path)) {
    return '开发副本'
  }
  if (/^\/(private\/)?(tmp|var\/folders)\//.test(path) || /\/(tmp|temp)\//.test(path)) {
    return '临时文件'
  }
  if (/^(tmp|temp|scratch|probe|debug)[-_.]/i.test(name) || /[-_](tmp|temp|scratch|probe)\./i.test(name)) {
    return '临时脚本'
  }
  if (/试渲染|旧渲染|\.cache\//.test(path)) {
    return '试渲染或缓存'
  }

  return ''
}

// ---------- Obsidian 语法 → 通用 Markdown（给面板里的 Markdown 元素画） ----------

export const NOTE_HREF = 'https://kb.note/'

const CALLOUT_ICON: Record<string, string> = {
  note: '📝', info: 'ℹ️', tip: '💡', hint: '💡', important: '📌', warning: '⚠️', caution: '⚠️',
  danger: '🚫', error: '🚫', success: '✅', check: '✅', question: '❓', faq: '❓', quote: '❝',
  cite: '❝', example: '🔎', abstract: '📄', summary: '📄', todo: '☑️', bug: '🐞', failure: '❌',
}

/**
 * 把 Obsidian 写法转成通用 Markdown：双链变成可点的链接（指向 NOTE_HREF + 编码后的绝对路径）、
 * 找不到的双链变斜体、提示块（callout）变带图标的引用、==高亮== 变粗体、图片和附件嵌入变一行文字、%%注释%% 去掉。
 */
export function obsidianToMarkdown(
  body: string,
  g: Pick<Graph, 'byKey' | 'byName'>,
): { text: string; hrefs: string[] } {
  const hrefs = new Set<string>()
  let fence = false
  const lines = body.replace(/%%[\s\S]*?%%/g, '').split('\n')
  const out: string[] = []
  let inCallout = false
  for (const line of lines) {
    if (/^\s*(```|~~~)/.test(line)) {
      fence = !fence
      out.push(line)
      continue
    }
    if (fence) {
      out.push(line)
      continue
    }
    let s = line
    // 提示块：去掉引用符号，标题单独一行加粗，内容按正文正常显示（引用样式会被画得很淡）
    const co = /^\s*>\s*\[!(\w+)\][+-]?[ \t]*(.*)$/.exec(s)
    if (co !== null) {
      inCallout = true
      const t = co[1]!
      const title = co[2]! !== '' ? co[2]! : t.charAt(0).toUpperCase() + t.slice(1)
      const icon = /^\p{Extended_Pictographic}/u.test(title) ? '' : `${CALLOUT_ICON[t.toLowerCase()] ?? '📝'} `
      if (out.length > 0 && out[out.length - 1] !== '') {
        out.push('')
      }
      out.push(`**${icon}${title}**  `)
      continue
    }
    if (inCallout) {
      if (/^\s*>/.test(s)) {
        s = s.replace(/^\s*>\s?/, '')
      } else {
        inCallout = false
      }
    }
    s = s.replace(/!\[\[([^\]]+)\]\]/g, (_m, inner: string) => `🖼 ${(inner.split('|')[0] ?? '').trim()}`)
    s = s.replace(/\[\[([^\]]+)\]\]/g, (_m, inner: string) => {
      const bar = inner.indexOf('|')
      const alias = bar >= 0 ? inner.slice(bar + 1).trim() : ''
      const raw = (bar >= 0 ? inner.slice(0, bar) : inner).trim()
      const label = (alias !== '' ? alias : raw.replace(/\.md$/i, '').split('#')[0]!.split('/').pop()! || raw)
        .replace(/[[\]]/g, '')
      const target = linkTarget(inner)
      const hit = target === undefined ? undefined : resolveLink(target, g)
      if (hit === undefined) {
        return target === undefined ? label : `*${label}*`
      }
      const href = NOTE_HREF + encodeURIComponent(hit.path).replace(/\(/g, '%28').replace(/\)/g, '%29')
      hrefs.add(href)

      return `[${label}](${href})`
    })
    s = s.replace(/==([^=\n]+)==/g, '**$1**')
    out.push(s)
  }

  const squeezed = out.filter((l, i) => !(l === '' && out[i - 1] === ''))

  return { text: squeezed.join('\n'), hrefs: [...hrefs].slice(0, 256) }
}
