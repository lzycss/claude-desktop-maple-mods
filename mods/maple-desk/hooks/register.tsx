import { atom, read, update } from 'claude-code'
import type { EngineInterface, FsEntry, PromptFillArgs, Register } from 'claude-code'

import type { MapleDeskDelivery, MapleDeskInfo, MapleDeskTab } from '../types'
import {
  NOTE_HREF,
  obsidianToMarkdown,
  MAX_FILE_BYTES,
  MAX_RECORDS,
  THUMB_B64_MAX,
  VAULT,
  configureDesk,
  baseName,
  buildGraph,
  dayMs,
  dayText,
  dirName,
  extOf,
  fmtAgo,
  fmtClock,
  fmtSize,
  cleanupReason,
  fmtTime,
  hashKey,
  iconSvg,
  isExcludedRel,
  kbMessage,
  kbRefMessage,
  kindOf,
  mergeDeliveries,
  obsidianUrl,
  parseNote,
  search,
  sectionText,
  shortDir,
  thumbKind,
  thumbSvg,
  validDeliveries,
  parseTranscript,
  resolvePath,
  isNoisePath,
} from './lib.js'
import type { Graph, Note } from './lib.js'

type Dollar = EngineInterface

// 顶层文件夹的 emoji：和 Obsidian 侧栏（知识库美化.css）里设的一一对应；子文件夹用默认的文件夹图标
const FOLDER_EMOJI: Record<string, string> = {
  影像创作: '🎬',
  AI知识库: '✨',
  设计与产品: '🎨',
  思维与商业: '🧠',
  股票知识库: '📈',
  生活与备忘: '🌿',
  智能体: '🤖',
}
const ROOT_NOTE_EMOJI: Record<string, string> = { '00_知识库首页': '🏠', '01_近期更新': '🕘' }
const hasEmoji = (t: string): boolean => /^\p{Extended_Pictographic}/u.test(t)
const PANE = 'maple-desk'
const TITLE = '小枫叶 · 工作台'
const STORE_KEY = 'deliveries'
const TRASH_LOG = 'trashLog'
const POLL_MS = 30_000
const CONFIRM_MS = 8_000
const PAGE = 30

// 暖炭配暖金
// 跟随 Claude 自带配色（主题键），深色、浅色模式自动适配
const GOLD = 'claude' // 强调色：标题竖条、计数、悬停
const SUB = 'claude'
const RED = 'error' // 只用于警示：断链、已删除
const LINE = 'rgba(127,127,127,0.28)' // 卡片边框
const TEXT = 'text'
const DIM = 'inactive'
const GRAY = 'subtle'

// ---------- 状态（面板绘制所依据的值都在 $.state，见 types/index.d.ts） ----------

const tabA = atom({ plugin: 'maple-desk', key: 'tab' } as const, 'delivery')
const historyOpenA = atom({ plugin: 'maple-desk', key: 'historyOpen' } as const, false)
const layoutA = atom({ plugin: 'maple-desk', key: 'layout' } as const, 'list')
const kindA = atom({ plugin: 'maple-desk', key: 'kind' } as const, 'all')
const kbViewA = atom({ plugin: 'maple-desk', key: 'kbView' } as const, 'tree')
const queryA = atom({ plugin: 'maple-desk', key: 'query' } as const, '')
const dirA = atom({ plugin: 'maple-desk', key: 'dir' } as const, '')
const openDirsA = atom({ plugin: 'maple-desk', key: 'openDirs' } as const, [])
const openTagsA = atom({ plugin: 'maple-desk', key: 'openTags' } as const, [])
const stackA = atom({ plugin: 'maple-desk', key: 'stack' } as const, [])
const limitA = atom({ plugin: 'maple-desk', key: 'limit' } as const, PAGE)
const recordsA = atom({ plugin: 'maple-desk', key: 'records' } as const, [], {
  shape: 'records-2',
})
const thumbsA = atom({ plugin: 'maple-desk', key: 'thumbs' } as const, [], {
  shape: 'thumbs-1',
})
const foundA = atom({ plugin: 'maple-desk', key: 'found' } as const, [], {
  shape: 'found-1',
})
const previewA = atom({ plugin: 'maple-desk', key: 'preview' } as const, '')
const syncedA = atom({ plugin: 'maple-desk', key: 'synced' } as const, 0)
const confirmA = atom({ plugin: 'maple-desk', key: 'confirm' } as const, '')
const hqA = atom({ plugin: 'maple-desk', key: 'hq' } as const, '')
const trashedA = atom({ plugin: 'maple-desk', key: 'trashed' } as const, [], {
  shape: 'trashed-1',
})
const tickA = atom({ plugin: 'maple-desk', key: 'tick' } as const, 0)
const missingA = atom({ plugin: 'maple-desk', key: 'missing' } as const, [], {
  shape: 'missing-1',
})
const EMPTY_INFO: MapleDeskInfo = {
  status: 'idle',
  notes: 0,
  links: 0,
  broken: 0,
  tags: 0,
  skipped: 0,
  at: 0,
  error: '',
}
const infoA = atom({ plugin: 'maple-desk', key: 'info' } as const, EMPTY_INFO, {
  shape: 'info-1',
})


type Kind = 'all' | 'doc' | 'image' | 'video' | 'md' | 'code' | 'other'
type KbView = 'tree' | 'recent' | 'tags'

// 引擎的 $ 不能当参数传，所以每个钩子经 withOps 拿到一组闭包。
type Ops = {
  list: (path: string) => Promise<FsEntry[]>
  read: (path: string) => Promise<string>
  readRange: (path: string, offset: number, length: number) => Promise<string>
  info: () => Promise<{ transcriptPath: string; scratchpadDir: string }>
  exists: (path: string) => Promise<boolean>
  stat: (path: string) => Promise<{ mtimeMs: number; size: number }>
  bytes: (path: string) => Promise<string>
  sid: () => Promise<string>
  root: string
  storeGet: (key: string) => Promise<unknown>
  storeSet: (key: string, value: unknown) => Promise<void>
  now: () => Promise<number>
  cwd: () => Promise<string>
  run: (argv: string[]) => Promise<{ exitCode: number; stderr: string; stdout: string }>
  draft: () => Promise<string>
  fill: (args: PromptFillArgs) => Promise<{ isFilled: boolean }>
  toast: (text: string) => void
  markSynced: () => Promise<void>
  setTrashed: (v: string[]) => Promise<unknown>
  later: (ms: number, fn: () => Promise<void>) => void
  open: () => Promise<unknown>
  register: () => Promise<unknown>
  get: {
    tab: () => Promise<MapleDeskTab>
    trashed: () => Promise<string[]>
    historyOpen: () => Promise<boolean>
    kind: () => Promise<Kind>
    kbView: () => Promise<KbView>
    query: () => Promise<string>
    dir: () => Promise<string>
    openDirs: () => Promise<string[]>
    openTags: () => Promise<string[]>
    stack: () => Promise<string[]>
    limit: () => Promise<number>
    records: () => Promise<MapleDeskDelivery[]>
    found: () => Promise<MapleDeskDelivery[]>
    tick: () => Promise<number>
    thumbs: () => Promise<string[]>
    missing: () => Promise<string[]>
    info: () => Promise<MapleDeskInfo>
  }
  set: {
    tab: (v: MapleDeskTab) => Promise<unknown>
    historyOpen: (v: boolean) => Promise<unknown>
    kind: (v: Kind) => Promise<unknown>
    kbView: (v: KbView) => Promise<unknown>
    query: (v: string) => Promise<unknown>
    dir: (v: string) => Promise<unknown>
    openDirs: (v: string[]) => Promise<unknown>
    openTags: (v: string[]) => Promise<unknown>
    stack: (v: string[]) => Promise<unknown>
    limit: (v: number) => Promise<unknown>
    records: (v: MapleDeskDelivery[]) => Promise<unknown>
    found: (v: MapleDeskDelivery[]) => Promise<unknown>
    thumbs: (v: string[]) => Promise<unknown>
    missing: (v: string[]) => Promise<unknown>
    info: (v: MapleDeskInfo) => Promise<unknown>
  }
}

// ---------- 知识库索引（体积大且可重建，放模块变量；热重载后按需重建） ----------

type DirEntry = { dirs: string[]; notes: Note[] }
type Index = {
  notes: Note[]
  graph: Graph
  children: Map<string, DirEntry>
  counts: Map<string, number>
  tagMap: Map<string, Note[]>
}

let INDEX: Index | undefined
let building: Promise<void> | undefined
let queue: Promise<void> = Promise.resolve()
let lazyScheduled = false
let booted = false
let seenTick = -1
let collecting = false
let lastSig = ''
let polling = false
const STATS = new Map<string, { size: number; mtimeMs: number }>()


function makeIndex(notes: Note[]): Index {
  const children = new Map<string, DirEntry>([['', { dirs: [], notes: [] }]])
  const counts = new Map<string, number>()
  const tagMap = new Map<string, Note[]>()
  const entry = (d: string): DirEntry => {
    let e = children.get(d)
    if (e === undefined) {
      e = { dirs: [], notes: [] }
      children.set(d, e)
    }

    return e
  }
  for (const n of notes) {
    entry(n.dir).notes.push(n)
    let cur = n.dir
    while (cur !== '') {
      counts.set(cur, (counts.get(cur) ?? 0) + 1)
      const parent = dirName(cur)
      const pe = entry(parent)
      if (!pe.dirs.includes(cur)) {
        pe.dirs.push(cur)
      }
      cur = parent
    }
    for (const t of n.tags) {
      tagMap.set(t, [...(tagMap.get(t) ?? []), n])
    }
  }
  for (const e of children.values()) {
    e.dirs.sort()
    e.notes.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
  }

  return { notes, graph: buildGraph(notes), children, counts, tagMap }
}

type VaultFile = { path: string; rel: string; mtime: number }

async function walkVault(o: Ops): Promise<{ files: VaultFile[]; skipped: number }> {
  const files: VaultFile[] = []
  let skipped = 0
  let level = ['']
  while (level.length > 0) {
    const next: string[] = []
    for (let i = 0; i < level.length; i += 8) {
      await Promise.all(
        level.slice(i, i + 8).map(async rel => {
          let entries
          try {
            entries = await o.list(rel === '' ? VAULT : `${VAULT}/${rel}`)
          } catch {
            return
          }
          for (const en of entries) {
            const childRel = rel === '' ? en.name : `${rel}/${en.name}`
            if (en.name.startsWith('.') || isExcludedRel(childRel)) {
              continue
            }
            if (en.kind === 'dir') {
              next.push(childRel)
            } else if (en.kind === 'file' && /\.md$/i.test(en.name)) {
              if (en.size > MAX_FILE_BYTES) {
                skipped++
              } else {
                files.push({ path: `${VAULT}/${childRel}`, rel: childRel, mtime: en.mtimeMs })
              }
            }
          }
        }),
      )
    }
    level = next
  }

  return { files, skipped }
}

async function buildIndex(o: Ops): Promise<void> {
  if (building !== undefined) {
    return building
  }
  if (VAULT === '') {
    await o.set.info({
      ...EMPTY_INFO,
      status: 'error',
      error: '未配置 Obsidian Vault 路径（可在 plugin userConfig 或 ~/.claude/maple-desk.json 中设置）',
    })
    return
  }
  building = (async () => {
    try {
      await o.set.info({ ...(await o.get.info()), status: 'loading', error: '' })
      const { files, skipped: big } = await walkVault(o)
      const notes: Note[] = []
      let skipped = big
      for (let i = 0; i < files.length; i += 12) {
        await Promise.all(
          files.slice(i, i + 12).map(async f => {
            try {
              const text = await o.read(f.path)
              if (typeof text === 'string' && text.length <= MAX_FILE_BYTES) {
                notes.push(parseNote({ path: f.path, rel: f.rel, mtime: f.mtime, text }))
              } else {
                skipped++
              }
            } catch {
              skipped++
            }
          }),
        )
      }
      notes.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0))
      INDEX = makeIndex(notes)
      await o.set.info({
        status: 'ready',
        notes: notes.length,
        links: INDEX.graph.linkCount,
        broken: INDEX.graph.brokenCount,
        tags: INDEX.tagMap.size,
        skipped,
        at: await o.now(),
        error: '',
      })
    } catch (err) {
      await o.set.info({
        ...EMPTY_INFO,
        status: 'error',
        error: String(err).slice(0, 120),
      })
    } finally {
      building = undefined
    }
  })()

  return building
}

async function ensureIndex(o: Ops): Promise<void> {
  if (INDEX === undefined) {
    await buildIndex(o)
  }
}

// ---------- 交付文件 ----------

function absolute(path: string, cwd: string): string {
  return path.startsWith('/') ? path : `${cwd.replace(/\/$/, '')}/${path}`
}

async function hydrate(o: Ops): Promise<void> {
  const stored = validDeliveries(await o.storeGet(STORE_KEY))
  await o.set.records(stored)
}

async function refreshMissing(o: Ops): Promise<void> {
  const rec = [...(await o.get.records()), ...(await o.get.found())]
  const paths = [...new Set(rec.map(d => d.path))].slice(0, 600)
  const gone: string[] = []
  for (let i = 0; i < paths.length; i += 16) {
    await Promise.all(
      paths.slice(i, i + 16).map(async p => {
        try {
          if (!(await o.exists(p))) {
            gone.push(p)
          }
        } catch {
          // 查不了就当它还在
        }
      }),
    )
  }
  await o.set.missing(gone)
}

// ---------- 缩略图（后台生成，完成后改 thumbs 状态触发重绘） ----------

const THUMBS = new Map<string, string>() // 路径 -> 缩略图 base64（jpeg）
const THUMB_FAIL = new Set<string>()
const THUMB_SEEN = new Set<string>()
type NoteImg = { b64: string; w: number; h: number } | null
const NOTE_IMG = new Map<string, NoteImg>()
const NOTE_IMG_SEEN = new Set<string>()

/** Obsidian 按文件名找附件：先试笔记同目录和库根目录，再在库里按文件名找。 */
async function findImage(o: Ops, notePath: string, ref: string): Promise<string | undefined> {
  for (const c of [`${dirName(notePath)}/${ref}`, `${VAULT}/${ref}`]) {
    if (await o.exists(c)) {
      return c
    }
  }
  const r = await o.run(['find', VAULT, '-name', baseName(ref), '-print', '-quit'])
  const found = r.stdout.trim()

  return found !== '' ? found : undefined
}

async function loadNoteImage(o: Ops, key: string, notePath: string, ref: string): Promise<void> {
  try {
    const src = await findImage(o, notePath, ref)
    if (src === undefined) {
      NOTE_IMG.set(key, null)

      return
    }
    const dir = `${o.root}/.cache/noteimg`
    await o.run(['mkdir', '-p', dir])
    const mt = (await o.stat(src)).mtimeMs
    const out = `${dir}/${hashKey(`${src}|${mt}`)}.jpg`
    let b64 = ''
    for (const size of ['560', '420', '320']) {
      const r = await o.run(thumbCmd(src, out, size))
      if (r.exitCode !== 0 || !(await o.exists(out))) {
        break
      }
      b64 = await o.bytes(out)
      if (b64 !== '' && b64.length <= THUMB_B64_MAX) {
        break
      }
    }
    if (b64 === '' || b64.length > THUMB_B64_MAX) {
      NOTE_IMG.set(key, null)

      return
    }
    const dims = (await o.run(['sips', '-g', 'pixelWidth', '-g', 'pixelHeight', out])).stdout
    const w = Number(/pixelWidth:\s*(\d+)/.exec(dims)?.[1] ?? 0)
    const h = Number(/pixelHeight:\s*(\d+)/.exec(dims)?.[1] ?? 0)
    NOTE_IMG.set(key, w > 0 && h > 0 ? { b64, w, h } : null)
  } catch {
    NOTE_IMG.set(key, null)
  } finally {
    try {
      await o.set.thumbs([...THUMBS.keys(), ...THUMB_FAIL, `~img${NOTE_IMG.size}`])
    } catch {
      // 重绘失败下次再说
    }
  }
}

const THUMB_QUEUE: string[] = []
let thumbRunning = 0

function thumbCmd(src: string, out: string, size: string): string[] {
  return ['sips', '-Z', size, '-s', 'format', 'jpeg', '-s', 'formatOptions', '60', src, '--out', out]
}

/** 缓存命中直接读；否则 sips（视频先 qlmanage 出整帧）。超过 120000 字符就降到 160 像素重做。 */
async function makeThumb(o: Ops, path: string): Promise<string | undefined> {
  const kind = thumbKind(path)
  if (kind === undefined) {
    return undefined
  }
  let mtime = 0
  try {
    mtime = (await o.stat(path)).mtimeMs
  } catch {
    return undefined
  }
  const dir = `${o.root}/.cache/thumbs`
  const key = hashKey(`${path}|${mtime}`)
  const out = `${dir}/${key}.jpg`
  if (await o.exists(out)) {
    const cached = await o.bytes(out)
    if (cached !== '' && cached.length <= THUMB_B64_MAX) {
      return cached
    }
  }
  await o.run(['mkdir', '-p', dir])
  let src = path
  let tmpDir: string | undefined
  let tmpPng: string | undefined
  if (kind === 'video') {
    tmpDir = `${dir}/t-${key}`
    tmpPng = `${tmpDir}/${baseName(path)}.png`
    await o.run(['mkdir', '-p', tmpDir])
    await o.run(['qlmanage', '-t', '-s', '240', '-o', tmpDir, path])
    if (!(await o.exists(tmpPng))) {
      await o.run(['rmdir', tmpDir])

      return undefined
    }
    src = tmpPng
  }
  let result: string | undefined
  for (const size of ['240', '160']) {
    const r = await o.run(thumbCmd(src, out, size))
    if (r.exitCode !== 0 || !(await o.exists(out))) {
      break
    }
    const b64 = await o.bytes(out)
    if (b64 !== '' && b64.length <= THUMB_B64_MAX) {
      result = b64

      break
    }
  }
  if (tmpPng !== undefined && tmpDir !== undefined) {
    // 只清自己生成的临时帧。
    await o.run(['rm', '-f', tmpPng])
    await o.run(['rmdir', tmpDir])
  }

  return result
}

async function pumpThumbs(o: Ops): Promise<void> {
  while (thumbRunning < 2 && THUMB_QUEUE.length > 0) {
    const path = THUMB_QUEUE.shift() as string
    thumbRunning++
    void (async () => {
      try {
        const b64 = await makeThumb(o, path)
        if (b64 === undefined) {
          THUMB_FAIL.add(path)
        } else {
          THUMBS.set(path, b64)
        }
      } catch {
        THUMB_FAIL.add(path)
      } finally {
        thumbRunning--
        try {
          await o.set.thumbs([...THUMBS.keys(), ...THUMB_FAIL])
          await pumpThumbs(o)
        } catch {
          // 重绘失败下次再说
        }
      }
    })()
  }
}

/** 把还没生成过的缩略图排进队列（绘制之外运行）。 */
function wantThumbs(o: Ops, paths: string[]): void {
  const fresh = paths.filter(p => thumbKind(p) !== undefined && !THUMB_SEEN.has(p))
  if (fresh.length === 0) {
    return
  }
  for (const p of fresh) {
    THUMB_SEEN.add(p)
    THUMB_QUEUE.push(p)
  }
  o.later(0, () => pumpThumbs(o))
}

async function run(o: Ops, argv: string[]): Promise<void> {
  try {
    const r = await o.run(argv)
    if (r.exitCode !== 0) {
      o.toast(`没打开成功：${r.stderr.trim().slice(0, 60) || '命令出错'}`)
    }
  } catch {
    o.toast('没打开成功')
  }
}

async function fillPrompt(o: Ops, text: string, hint: string): Promise<void> {
  let draft = ''
  try {
    draft = await o.draft()
  } catch {
    // 读不到草稿就当空
  }
  try {
    const r = await o.fill(draft === '' ? { text } : { text: '\n' + text, mode: 'append' })
    o.toast(r.isFilled ? `已填入输入框：${hint}` : '现在填不进输入框（可能有对话框挡着）')
  } catch {
    o.toast('填入输入框失败')
  }
}

async function goTab(o: Ops, tab: MapleDeskTab): Promise<void> {
  await Promise.all([
    o.set.tab(tab),
    o.set.stack([]),
    o.set.limit(PAGE),
  ])
  if (tab === 'delivery') {
    await collect(o).catch(() => {})
  } else {
    await ensureIndex(o)
  }
}

async function openNote(o: Ops, path: string): Promise<void> {
  const stack = await o.get.stack()
  await Promise.all([o.set.stack([...stack, path]), o.set.limit(PAGE)])
}

// ---------- 从本对话的记录里找交付（含子智能体的记录） ----------

let HOME = ''
const CHUNK = 4 * 1024 * 1024 - 1

async function resolveRuntimeConfig(
  $: EngineInterface,
  options?: Record<string, unknown>,
): Promise<void> {
  if (HOME === '') {
    HOME = (await $.env.get('HOME').catch(() => undefined)) ?? (/^\/Users\/[^/]+/.exec(VAULT)?.[0]) ?? ''
  }
  if (VAULT !== '') {
    return
  }
  let vaultPath = typeof options?.vaultPath === 'string' ? options.vaultPath.trim() : ''
  let vaultName = typeof options?.vaultName === 'string' ? options.vaultName.trim() : ''
  let privatePrefix = typeof options?.privatePrefix === 'string' ? options.privatePrefix.trim() : ''

  if (vaultPath === '') {
    vaultPath = (await $.env.get('MAPLE_DESK_VAULT').catch(() => undefined)) ?? ''
  }
  if (vaultPath === '' && HOME !== '') {
    try {
      const cfgRaw = await $.fs.read(`${HOME}/.claude/maple-desk.json`)
      if (typeof cfgRaw === 'string') {
        const cfg = JSON.parse(cfgRaw) as { vaultPath?: string; vaultName?: string; privatePrefix?: string }
        if (typeof cfg.vaultPath === 'string') vaultPath = cfg.vaultPath.trim()
        if (typeof cfg.vaultName === 'string' && vaultName === '') vaultName = cfg.vaultName.trim()
        if (typeof cfg.privatePrefix === 'string' && privatePrefix === '') privatePrefix = cfg.privatePrefix.trim()
      }
    } catch {}
  }
  if (vaultPath.startsWith('~/') && HOME !== '') {
    vaultPath = HOME + vaultPath.slice(1)
  }
  if (vaultPath === '' && HOME !== '') {
    try {
      const docs = `${HOME}/Library/Mobile Documents/iCloud~md~obsidian/Documents`
      const list = await $.fs.list(docs)
      const vaults = []
      for (const en of list) {
        if (en.kind === 'dir' && (await $.fs.exists(`${docs}/${en.name}/.obsidian`).catch(() => false))) {
          vaults.push(`${docs}/${en.name}`)
        }
      }
      if (vaults.length === 1 && vaults[0]) {
        vaultPath = vaults[0]
      }
    } catch {}
  }
  configureDesk({
    vaultPath,
    vaultName,
    privatePrefix: privatePrefix || 'Private',
  })
}

async function readLines(o: Ops, path: string): Promise<string[]> {
  const { size } = await o.stat(path)
  const start = Math.max(0, size - 16 * CHUNK) // 只看最后 64MB
  const lines: string[] = []
  for (let off = start; off < size; off += CHUNK) {
    const text = await o.readRange(path, off, Math.min(CHUNK, size - off))
    const parts = text.split('\n')
    // 块边界上被切开的那一行解析不了，直接丢掉。
    lines.push(...(off === start ? parts : parts.slice(1)))
  }

  return lines
}

async function collect(o: Ops, force = false): Promise<void> {
  if (collecting) {
    return
  }
  collecting = true
  try {
    const { transcriptPath, scratchpadDir } = await o.info()
    if (transcriptPath === '') {
      return
    }
    // 记录没变就不重扫（自动轮询靠它省力）；手动刷新强制重扫。
    try {
      const t = await o.stat(transcriptPath)
      const sig = `${t.size}|${t.mtimeMs}`
      if (!force && sig === lastSig) {
        await o.markSynced()

        return
      }
      lastSig = sig
    } catch {
      // 读不到就照常扫
    }
    const files = [transcriptPath]
    const subDir = `${transcriptPath.replace(/\.jsonl$/, '')}/subagents`
    try {
      for (const en of await o.list(subDir)) {
        if (en.kind === 'file' && en.name.endsWith('.jsonl')) {
          files.push(`${subDir}/${en.name}`)
        }
      }
    } catch {
      // 没有子智能体
    }
    const cwd = await o.cwd()
    const sid = await o.sid()
    const best = new Map<string, MapleDeskDelivery>()
    for (const f of files) {
      let lines: string[]
      try {
        lines = await readLines(o, f)
      } catch {
        continue
      }
      for (const x of parseTranscript(lines)) {
        const path = resolvePath(x.path, cwd, HOME)
        if (isNoisePath(path)) {
          continue
        }
        // 临时目录里自己写的脚本不算交付；发给你、提到的才算。
        const isScratch = scratchpadDir !== '' && path.startsWith(scratchpadDir)
        if (isScratch && x.src !== 'send' && x.src !== 'mention') {
          continue
        }
        const cur = best.get(path)
        const rank = (s: string) => (s === 'send' ? 3 : s === 'mention' ? 2 : s === 'write' ? 1 : 0)
        if (cur === undefined || rank(x.src) > rank(cur.src) || (rank(x.src) === rank(cur.src) && x.at > cur.at)) {
          best.set(path, { path, at: x.at || (cur?.at ?? 0), src: x.src as MapleDeskDelivery['src'], sid })
        }
      }
    }
    const kept: MapleDeskDelivery[] = []
    const all = [...best.values()]
    for (let i = 0; i < all.length; i += 16) {
      await Promise.all(
        all.slice(i, i + 16).map(async d => {
          try {
            const st = (await o.stat(d.path)) as { mtimeMs: number; size?: number; kind?: string }
            STATS.set(d.path, { size: st.size ?? 0, mtimeMs: st.mtimeMs })
            if (st.kind !== undefined && st.kind !== 'file') {
              return
            }
            if (d.src === 'bash') {
              // 命令里提到的文件：命令之后被改过，才算这条命令产出的
              if (st.mtimeMs >= d.at - 3000) {
                kept.push({ ...d, src: 'edit', at: Math.max(d.at, st.mtimeMs) })
              }

              return
            }
            kept.push(d)
          } catch {
            // 文件不存在：正文里顺口提到的、命令里读的不算；写过、发过的记为已移动
            if (d.src !== 'mention' && d.src !== 'bash') {
              kept.push(d)
            }
          }
        }),
      )
    }
    kept.sort((a, b) => b.at - a.at)
    await o.set.found(kept.slice(0, 300))
    await refreshMissing(o)
    await o.markSynced()
  } finally {
    collecting = false
  }
}

/** 交付页开着时每 30 秒看一眼记录有没有变；变了才重扫。出错就停，面板重绘时会重新起。 */
function startPoll(o: Ops): void {
  if (polling) {
    return
  }
  polling = true
  const step = async (): Promise<void> => {
    try {
      if ((await o.get.tab()) === 'delivery') {
        await collect(o)
      }
    } catch {
      polling = false

      return
    }
    o.later(POLL_MS, step)
  }
  o.later(POLL_MS, step)
}

async function copyPath(o: Ops, path: string): Promise<void> {
  try {
    const r = await o.run(['osascript', '-e', `set the clipboard to ${JSON.stringify(path)}`])
    o.toast(r.exitCode === 0 ? '路径已复制' : '没复制成功')
  } catch {
    o.toast('没复制成功')
  }
}

/** 移入废纸篓（可恢复）。先走访达（能“放回原处”），不行再直接移动。成功的写进清理记录。 */
async function trashFiles(o: Ops, items: { path: string; reason: string }[]): Promise<void> {
  const done: string[] = []
  for (const it of items) {
    try {
      if (!(await o.exists(it.path))) {
        done.push(it.path)
        continue
      }
      const q = JSON.stringify(it.path)
      await o.run(['osascript', '-e', `tell application "Finder" to delete POSIX file ${q}`])
      if (await o.exists(it.path)) {
        const ts = String(await o.now())
        await o.run(['mv', '-n', it.path, `${HOME}/.Trash/${baseName(it.path)} ${ts}`])
      }
      if (!(await o.exists(it.path))) {
        done.push(it.path)
      }
    } catch {
      // 这一个没成功，留在清单里
    }
  }
  if (done.length > 0) {
    const at = await o.now()
    const log = ((await o.storeGet(TRASH_LOG)) as { path: string; at: number; reason: string }[] | undefined) ?? []
    const fresh = done.map(p => ({ path: p, at, reason: items.find(i => i.path === p)?.reason ?? '' }))
    await o.storeSet(TRASH_LOG, [...fresh, ...log].slice(0, 200))
    await o.setTrashed([...done, ...(await o.get.trashed())].slice(0, 200))
  }
  o.toast(
    done.length === items.length
      ? `已移入废纸篓 ${done.length} 个，可在废纸篓恢复`
      : `移入 ${done.length} 个，另有 ${items.length - done.length} 个没成功`,
  )
}

async function boot(o: Ops): Promise<void> {
  try {
    await hydrate(o)
  } catch {
    // 记录读不出来就从空开始
  }
  await collect(o).catch(() => {})
  await refreshMissing(o)
  await buildIndex(o)
}

const TAB_WORDS: Record<string, MapleDeskTab> = {
  交付: 'delivery',
  成品: 'delivery',
  清理: 'tidy',
  知识库: 'kb',
  整理: 'tidy',
  双链: 'tidy',
  概览: 'tidy',
}

// ---------- 注册 ----------

export const register: Register = (on, options) => {
  on('session.start', async ($, e, next) => {
    await resolveRuntimeConfig($, options)
    await $.command.register({
      name: 'maple-desk',
      description: '打开小枫叶工作台（可跟页名：成品、知识库、整理，或直接跟搜索关键词）',
      argumentHint: '[页名或关键词]',
    })
    void $.ui.open({ id: PANE, title: TITLE })
    // 给 Claude 自己调界面用：调用它会让改过的代码先重新加载，再重绘面板。
    await $.tool
      .register({
        name: 'refresh_pane',
        description:
          '重新加载并重绘小枫叶工作台面板（改完插件代码后用来查看效果）。可选 tab：delivery / kb / tidy；可选 note：知识库笔记的绝对路径，打开它的详情。',
        inputSchema: {
          type: 'object',
          properties: {
            tab: { type: 'string', enum: ['delivery', 'kb', 'tidy'] },
            note: { type: 'string' },
            dirs: { type: 'array', items: { type: 'string' } },
            layout: { type: 'string', enum: ['grid', 'list'] },
            preview: { type: 'string' },
          },
        },
      })
      .catch(() => {})

    return next(e)
  })

  on('tool.call', { tool: 'mcp__maple-desk__refresh_pane' }, async ($, e) => {
    const input = e as unknown as { tab?: MapleDeskTab; note?: string; dirs?: string[]; layout?: 'grid' | 'list'; preview?: string }
    await $.ui.open({ id: PANE, title: TITLE })
    if (input.tab !== undefined) {
      await update($, tabA, () => input.tab as MapleDeskTab)
    }
    await update($, stackA, () => (input.note !== undefined ? [input.note] : []))
    if (input.layout !== undefined) {
      await update($, layoutA, () => input.layout as 'grid' | 'list')
    }
    if (input.dirs !== undefined) {
      await update($, openDirsA, () => input.dirs as string[])
    }
    await update($, previewA, () => input.preview ?? '')
    await update($, tickA, n => n + 1)

    return { result: '面板已刷新' }
  })

  on('command.run', { command: 'maple-desk' }, async ($, e) => {
    await $.ui.open({ id: PANE, title: TITLE })
    const arg = e.args.trim()
    const tab = TAB_WORDS[arg]
    if (tab !== undefined) {
      await update($, tabA, () => tab)
      await update($, stackA, () => [])
      await update($, limitA, () => PAGE)
    } else if (arg !== '') {
      await update($, tabA, () => 'kb')
      await update($, queryA, () => arg)
      await update($, stackA, () => [])
    }

    return { text: '小枫叶工作台已打开。' }
  })

  // 交付记录：Write、Edit、NotebookEdit、SendUserFile 成功之后才记。
  on(
    'tool.call',
    { tool: ['Write', 'Edit', 'NotebookEdit', 'SendUserFile'] },
    async ($, e, next) => {
      const ran = await next(e)
      if (ran.deny !== undefined || ran.isError === true) {
        return ran
      }
      // 记录失败不能影响工具本身。
      queue = queue
        .then(async () => {
          const input = e as unknown as {
            tool: string
            file_path?: string
            notebook_path?: string
            files?: string[]
          }
          const src: MapleDeskDelivery['src'] =
            input.tool === 'Write' ? 'write' : input.tool === 'SendUserFile' ? 'send' : 'edit'
          const raw =
            input.tool === 'SendUserFile'
              ? (input.files ?? [])
              : [input.tool === 'NotebookEdit' ? input.notebook_path : input.file_path]
          const paths = raw.filter((p): p is string => typeof p === 'string' && p !== '')
          if (paths.length === 0) {
            return
          }
          const at = await $.clock.now()
          const cwd = paths.some(p => !p.startsWith('/')) ? await $.session.cwd() : '/'
          const sid = await $.session.id()
          const fresh = paths.map(p => ({ path: absolute(p, cwd), at, src, sid }))
          const merged = mergeDeliveries(validDeliveries(await $.store.get(STORE_KEY)), fresh)
          await $.store.set(STORE_KEY, merged)
          await update($, recordsA, () => merged)
          const gone = await read($, missingA)
          if (gone.length > 0) {
            await update($, missingA, () => gone.filter(g => !fresh.some(f => f.path === g)))
          }
        })
        .catch(() => {})
      await queue

      return ran
    },
  ).catch(($, e, next) => next(e))

  // 每个回合结束：通知面板重新扫一次本对话的记录。
  on('turn.complete', async ($, e, next) => {
    const r = await next(e)
    try {
      await update($, tickA, n => n + 1)
    } catch {
      // 面板没开也没关系
    }

    return r
  })

  // 右键菜单：对话里的文件路径（链接、选中文字、代码）可以直接在访达中显示、打开、发给我；
  // 在任何一行上都能打开工作台。
  on('ui.render', { component: 'ContextMenu' }, async ($, e) => {
    await resolveRuntimeConfig($, options)
    const { Box, Button, Text } = $.ui.resolve(e)
    const raw = [e.props.link?.href, e.props.selection?.text, e.props.code?.text]
      .filter((x): x is string => typeof x === 'string')
      .map(x => x.trim().replace(/^file:\/\//, ''))
    let path: string | undefined
    for (const r of raw) {
      let p = r.split('\n')[0]?.trim().replace(/^[`'"]|[`'"]$/g, '').replace(/:\d+(-\d+)?$/, '') ?? ''
      try {
        p = decodeURIComponent(p)
      } catch {
        // 保持原样
      }
      if (p.startsWith('~/')) {
        p = HOME + p.slice(1)
      } else if (p !== '' && !p.startsWith('/') && /\.[A-Za-z0-9]{1,6}$/.test(p) && !/^[a-z]+:/i.test(p)) {
        p = `${(await $.session.cwd()).replace(/\/$/, '')}/${p}`
      }
      if (p.startsWith('/') && (await $.fs.exists(p).catch(() => false))) {
        path = p
        break
      }
    }
    const openPane = async (tab: MapleDeskTab) => {
      await $.ui.open({ id: PANE, title: TITLE })
      await update($, tabA, () => tab)
      await update($, stackA, () => [])
    }

    const openFull = async () => {
      await $.ui.open({ id: PANE, title: TITLE, placement: 'full', closeOnEscape: true })
      await update($, tabA, () => 'delivery' as MapleDeskTab)
      await update($, stackA, () => [])
    }

    return (
      <Box flexDirection="column">
        {path !== undefined && (
          <Button key="cm:fx" onPress={() => $.process.run(['open', '-R', path as string])}>
            📂 在访达中显示 <Text dimColor>{baseName(path)}</Text>
          </Button>
        )}
        {path !== undefined && (
          <Button key="cm:open" onPress={() => $.process.run(['open', path as string])}>
            ↗ 打开
          </Button>
        )}
        {path !== undefined && (
          <Button
            key="cm:send"
            onPress={() => $.prompt.fill({ text: `请看一下这个文件：${path as string}`, mode: 'insert' })}
          >
            ✉ 发给我
          </Button>
        )}
        <Button key="cm:desk" onPress={() => openPane('delivery')}>
          📦 工作台：本对话交付
        </Button>
        <Button key="cm:desk-full" onPress={openFull}>
          ⛶ 全屏工作台 <Text dimColor>Esc 退出</Text>
        </Button>
      </Box>
    )
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    await resolveRuntimeConfig($, options)
    const o: Ops = {
      list: path => $.fs.list(path),
      read: async path => {
        const t = await $.fs.read(path)
        if (typeof t !== 'string') {
          throw new Error('not text')
        }

        return t
      },
      readRange: async (path, offset, length) => {
        const t = await $.fs.read(path, { offset, length })

        return typeof t === 'string' ? t : ''
      },
      exists: path => $.fs.exists(path),
      stat: path => $.fs.stat(path),
      bytes: async path => {
        const b = await $.fs.read(path, { as: 'bytes' })

        return typeof b === 'string' ? '' : b.base64
      },
      sid: () => $.session.id(),
      info: async () => {
        const i = await $.session.info()

        return { transcriptPath: i.transcriptPath, scratchpadDir: i.scratchpadDir ?? '' }
      },
      root: $.plugin.root,
      storeGet: key => $.store.get(key),
      storeSet: (key, value) => $.store.set(key, value),
      now: () => $.clock.now(),
      cwd: () => $.session.cwd(),
      run: argv => $.process.run(argv),
      draft: async () => (await $.prompt.read()).text,
      fill: args => $.prompt.fill(args),
      toast: text => $.ui.toast(text),
      markSynced: async () => {
        const t = await $.clock.now()
        await update($, syncedA, () => t)
      },
      setTrashed: v => update($, trashedA, () => v),
      later: (ms, cb) => {
        $.clock.after(ms, cb)
      },
      open: () => $.ui.open({ id: PANE, title: TITLE }),
      register: () =>
        $.command.register({
          name: 'maple-desk',
          description: '打开小枫叶工作台（可跟页名：成品、知识库、整理，或直接跟搜索关键词）',
          argumentHint: '[页名或关键词]',
        }),
      get: {
        tab: async () => await read($, tabA),
        trashed: async () => await read($, trashedA),
        historyOpen: async () => await read($, historyOpenA),
        kind: async () => await read($, kindA),
        kbView: async () => await read($, kbViewA),
        query: async () => await read($, queryA),
        dir: async () => await read($, dirA),
        openDirs: async () => await read($, openDirsA),
        openTags: async () => await read($, openTagsA),
        stack: async () => await read($, stackA),
        limit: async () => await read($, limitA),
        records: async () => await read($, recordsA),
        found: async () => await read($, foundA),
        tick: async () => await read($, tickA),
        thumbs: async () => await read($, thumbsA),
        missing: async () => await read($, missingA),
        info: async () => await read($, infoA),
      },
      set: {
        tab: v => update($, tabA, () => v),
        historyOpen: v => update($, historyOpenA, () => v),
        kind: v => update($, kindA, () => v),
        kbView: v => update($, kbViewA, () => v),
        query: v => update($, queryA, () => v),
        dir: v => update($, dirA, () => v),
        openDirs: v => update($, openDirsA, () => v),
        openTags: v => update($, openTagsA, () => v),
        stack: v => update($, stackA, () => v),
        limit: v => update($, limitA, () => v),
        records: v => update($, recordsA, () => v),
        found: v => update($, foundA, () => v),
        thumbs: v => update($, thumbsA, () => v),
        missing: v => update($, missingA, () => v),
        info: v => update($, infoA, () => v),
      },
    }

    const table = $.ui.resolve(e)
    const { Box, Text, Button, Input, Markdown } = table
    // 终端没有 Svg，缩略图和图标只在桌面等有它的界面上画。
    const Svg = 'Svg' in table ? table.Svg : undefined
    const [rawTab, kbView, query, openDirs, openTags, stack, limit, tick] = await Promise.all([
      o.get.tab(),
      o.get.kbView(),
      o.get.query(),
      o.get.openDirs(),
      o.get.openTags(),
      o.get.stack(),
      o.get.limit(),
      o.get.tick(),
    ])
    const [records, found, thumbs, missing, info, now, historyOpen, sid] = await Promise.all([
      o.get.records(),
      o.get.found(),
      o.get.thumbs(),
      o.get.missing(),
      o.get.info(),
      o.now(),
      o.get.historyOpen(),
      o.sid().catch(() => ''),
    ])
    const tab: MapleDeskTab = rawTab === 'kb' || rawTab === 'tidy' ? rawTab : 'delivery'
    const idx = INDEX
    const selected = stack[stack.length - 1]

    if (!booted) {
      booted = true
      o.later(0, () => boot(o).catch(() => {}))
    }
    // 回合结束（tick 变了）就在绘制之外重新扫一次本对话的记录。
    if (tick !== seenTick) {
      seenTick = tick
      o.later(300, () => collect(o).catch(() => {}))
    }
    if (idx === undefined && info.status !== 'loading' && !lazyScheduled && tab !== 'delivery') {
      lazyScheduled = true
      o.later(50, async () => {
        lazyScheduled = false
        try {
          await ensureIndex(o)
        } catch {
          // 下次绘制再试
        }
      })
    }

    // ================= 设计零件 =================
    // 规则：能点的东西都有悬停反馈（整块变底色、标题变金加下划线）；
    //      不能点的文字一律灰色、无反馈。每个模块是一张卡片，模块之间留白。
    const kind = await o.get.kind()
    const layout = await read($, layoutA)
    const preview = await read($, previewA)
    const synced = await read($, syncedA)
    const confirm = await read($, confirmA)
    const hq = await read($, hqA)
    const trashed = await read($, trashedA)
    startPoll(o)
    const INSET = e.surface === 'terminal' ? 0 : 1
    const CARD = 'rgba(127,127,127,0.06)' // 模块卡片底色（半透明，跟随主题）
    const HOVER = 'rgba(127,127,127,0.16)' // 悬停底色
    const TILE_W = 7 // 图标格子宽度（字符格），固定不随侧栏缩放
    const intro = (s: string) => (
      <Box paddingBottom="xs">
        <Text size="footnote" color={GRAY}>
          {s}
        </Text>
      </Box>
    )
    const sectionHead = (title: string, count?: number, hint?: string, right?: unknown) => (
      <Box flexDirection="column">
        <Box flexDirection="row" alignItems="center" justifyContent="space-between">
          <Box flexDirection="row" gap="xs" alignItems="center">
            <Text color={GOLD} weight="bold">
              ▍
            </Text>
            <Text weight="semibold" color={TEXT}>
              {title}
            </Text>
            {count !== undefined && (
              <Text size="footnote" weight="semibold" color={GOLD} tabular>
                {`${count}`}
              </Text>
            )}
          </Box>
          {right as never}
        </Box>
        {hint !== undefined && (
          <Text size="caption" color={GRAY}>
            {hint}
          </Text>
        )}
      </Box>
    )
    // 模块卡片：每个分组装进一张有底色的卡片，分界清楚。
    const panel = (children: unknown, accent = LINE) => (
      <Box
        flexDirection="column"
        marginTop="xs"
        paddingX="sm"
        paddingY="xs"
        borderStyle="round"
        borderColor={accent}
        backgroundColor={CARD}
        overflow="hidden"
      >
        {children as never}
      </Box>
    )
    const section = (title: string, count?: number, hint?: string) => (
      <Box marginTop="sm">{sectionHead(title, count, hint)}</Box>
    )
    const empty = (s: string) => (
      <Box paddingY="sm">
        <Text size="footnote" color={GRAY}>
          {s}
        </Text>
      </Box>
    )
    const metaLine = (s: string, color = GRAY, inset = INSET) => (
      <Box paddingLeft={inset} minWidth={0}>
        <Text size="caption" color={color} wrap="truncate-start">
          {s}
        </Text>
      </Box>
    )
    // 可点的一行：整行有悬停底色，标题悬停变金并加下划线。
    const item = (
      key: string,
      title: string,
      meta: string,
      onPress: () => Promise<unknown>,
      opts: { color?: string; indent?: number; metaColor?: string; size?: 'footnote' | 'body' } = {},
    ) => (
      <Box
        key={`row:${key}`}
        flexDirection="column"
        paddingTop="xs"
        paddingLeft={opts.indent ?? 0}
        minWidth={0}
        overflow="hidden"
        hover={{ backgroundColor: HOVER }}
      >
        <Button key={key} plain onPress={onPress}>
          <Text
            color={opts.color ?? TEXT}
            size={opts.size}
            wrap="truncate-end"
            hover={{ color: GOLD, underline: true }}
          >
            {title}
          </Text>
        </Button>
        {meta !== '' && metaLine(meta, opts.metaColor)}
      </Box>
    )
    const more = (key: string, total: number, shown: number, onPress: () => Promise<unknown>) =>
      total > shown ? (
        <Box key={`row:${key}`} paddingY="xs" hover={{ backgroundColor: HOVER }}>
          <Button key={key} plain onPress={onPress}>
            <Text size="footnote" color={GOLD} hover={{ underline: true }}>
              {`↓ 显示更多 · 还有 ${total - shown} 条`}
            </Text>
          </Button>
        </Box>
      ) : null
    const segment = (key: string, label: string, active: boolean, fn: () => Promise<unknown>) => (
      <Button key={key} variant={active ? 'primary' : 'secondary'} onPress={fn}>
        {label}
      </Button>
    )
    // 标签页：像 Obsidian 的标签栏，选中的一个有淡底和加粗，其余灰字，悬停变金
    const navTab = (key: string, label: string, active: boolean, fn: () => Promise<unknown>, chip = false) =>
      chip ? (
        <Box
          key={`nt:${key}`}
          paddingX="xs"
          backgroundColor={active ? 'rgba(127,127,127,0.30)' : undefined}
          hover={active ? undefined : { backgroundColor: HOVER }}
        >
          <Button key={key} plain onPress={fn}>
            <Text size="footnote" weight={active ? 'semibold' : 'regular'} color={active ? TEXT : DIM} hover={{ color: GOLD }}>
              {label}
            </Text>
          </Button>
        </Box>
      ) : (
        <Box
          key={`nt:${key}`}
          paddingX="sm"
          paddingY="xs"
          borderStyle={active ? 'round' : undefined}
          borderColor={LINE}
          backgroundColor={active ? 'rgba(127,127,127,0.18)' : undefined}
          hover={active ? undefined : { backgroundColor: HOVER }}
        >
          <Button key={key} plain onPress={fn}>
            <Text weight={active ? 'semibold' : 'regular'} color={active ? TEXT : DIM} hover={{ color: GOLD }}>
              {label}
            </Text>
          </Button>
        </Box>
      )
    // 顶栏小标签：每一项只有淡底、不画边框；arrowFrom 之后的项前面加「›」箭头
    const chipBar = (
      key: string,
      chips: { k: string; label: string; gold?: boolean; fn?: () => Promise<unknown> }[],
      arrowFrom = 99,
    ) => (
      <Box key={key} flexDirection="row" alignItems="center" flexWrap="wrap" gap="xs" marginTop="sm" paddingBottom="xs" minWidth={0}>
        {chips.map((c, i) => (
          <Box key={`chip:${c.k}`} flexDirection="row" alignItems="center" gap="xs">
            {i >= arrowFrom ? (
              <Text size="caption" color={GRAY}>
                ›
              </Text>
            ) : null}
            <Box backgroundColor={CARD} paddingX="xs" hover={c.fn !== undefined ? { backgroundColor: HOVER } : undefined}>
              {c.fn !== undefined ? (
                <Button key={`crumb:${c.k}`} plain onPress={c.fn}>
                  <Text size="caption" color={c.gold === true ? GOLD : DIM} hover={{ color: GOLD }}>
                    {c.label}
                  </Text>
                </Button>
              ) : (
                <Text size="caption" color={GRAY}>
                  {c.label}
                </Text>
              )}
            </Box>
          </Box>
        ))}
      </Box>
    )
    // 图片块：按文件名找图、压缩后用 Svg 画（笔记里的嵌入图和预览页的图片共用）
    const imageBlock = (notePath: string, ref: string, k: number) => {
      const key = `${notePath}|${ref}`
      if (!NOTE_IMG.has(key) && !NOTE_IMG_SEEN.has(key)) {
        NOTE_IMG_SEEN.add(key)
        o.later(0, () => loadNoteImage(o, key, notePath, ref))
      }
      const img = NOTE_IMG.get(key)
      if (img === undefined || Svg === undefined || img === null) {
        return (
          <Box key={`img:${k}`} paddingY="xs">
            <Text size="footnote" color={GRAY}>
              {img === undefined ? `🖼 ${baseName(ref)} 加载中……` : `🖼 ${baseName(ref)}（没能显示这张图）`}
            </Text>
          </Box>
        )
      }
      const H = Math.min(480, Math.round((330 * img.h) / img.w))
      const Wd = Math.round((H * img.w) / img.h)
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${Wd}" height="${H}" viewBox="0 0 ${img.w} ${img.h}"><image href="data:image/jpeg;base64,${img.b64}" width="${img.w}" height="${img.h}"/></svg>`

      return (
        <Box key={`img:${k}`} paddingY="xs">
          <Svg source={svg} alt={baseName(ref)} width={Wd} height={H} />
        </Box>
      )
    }
    // 小的图形按钮：符号 + 字，悬停变金。
    const iconBtn = (key: string, label: string, fn: () => Promise<unknown>, color = DIM) => (
      <Box key={`ib:${key}`} flexShrink={0}>
        <Button key={key} plain onPress={fn}>
          <Text size="footnote" color={color} hover={{ color: GOLD, underline: true }}>
            {label}
          </Text>
        </Button>
      </Box>
    )
    const openNoteRow = (n: Note, tag: string, meta: string, indent = 0) =>
      item(`${tag}:${n.path}`, n.title, meta, () => openNote(o, n.path), { indent })

    const finished = new Set(thumbs)
    const picture = (d: MapleDeskDelivery, size: number) => {
      if (Svg === undefined) {
        return null
      }
      const tk = thumbKind(d.path)
      const b64 = THUMBS.get(d.path)
      const source =
        tk !== undefined && b64 !== undefined && finished.has(d.path)
          ? thumbSvg(b64, tk === 'video')
          : iconSvg(extOf(d.path), false)

      return (
        <Box flexShrink={0}>
          <Svg source={source} alt={`${baseName(d.path)} 的缩略图`} width={size} height={size} />
        </Box>
      )
    }

    const goneSet = new Set(missing)
    const mineAll = mergeDeliveries(
      found,
      records.filter(d => sid !== '' && d.sid === sid),
    )
    const aliveAll = mineAll.filter(d => !goneSet.has(d.path))
    // 待清理：本对话自己产出的备份、临时和开发副本；发给你的、口头提到的绝不算。
    const cleanable = aliveAll
      .map(d => ({ d, why: d.src === 'send' || d.src === 'mention' ? '' : cleanupReason(d.path) }))
      .filter(x => x.why !== '')
    const cleanSet = new Map(cleanable.map(x => [x.d.path, x.why]))
    const metaOf = (d: MapleDeskDelivery) => {
      const st = STATS.get(d.path)
      const parts = [fmtAgo(st?.mtimeMs ?? d.at, now)]
      if (st !== undefined && st.size > 0) {
        parts.push(fmtSize(st.size))
      }
      const why = cleanSet.get(d.path)
      if (why !== undefined) {
        parts.push(why)
      }

      return parts.join(' · ')
    }
    // 两步确认：第一次点只“上膛”，8 秒内再点才真的移入废纸篓；超时自动复位。
    const armed = (key: string) => {
      const i = confirm.lastIndexOf('|')

      return i > 0 && confirm.slice(0, i) === key && now - Number(confirm.slice(i + 1)) < CONFIRM_MS
    }
    const pressTrash = async (key: string, items: { path: string; reason: string }[]) => {
      if (armed(key)) {
        await update($, confirmA, () => '')
        await trashFiles(o, items)
        await collect(o, true).catch(() => {})
      } else {
        await update($, confirmA, () => `${key}|${Date.now()}`)
        o.later(CONFIRM_MS, async () => {
          await update($, confirmA, () => '')
        })
      }
    }

    // ================= 交付 =================
    const KIND_LABEL: [Kind, string, string][] = [
      ['doc', '文档', '📄'],
      ['md', '文稿', '📝'],
      ['image', '图片', '🖼'],
      ['video', '视频', '🎬'],
      ['code', '代码', '⌘'],
      ['other', '其他', '📦'],
    ]
    const bigStat = (n: string, label: string, color: string) => (
      <Box flexDirection="column" flexGrow={1} minWidth={0}>
        <Text size="title" weight="bold" color={color} tabular>
          {n}
        </Text>
        <Text size="caption" color={GRAY}>
          {label}
        </Text>
      </Box>
    )
    const deliveryView = () => {
      const gone = goneSet
      const mine = mineAll
      const alive = aliveAll
      const counts = new Map<string, number>()
      for (const d of alive) {
        counts.set(kindOf(d.path), (counts.get(kindOf(d.path)) ?? 0) + 1)
      }
      const present = KIND_LABEL.filter(([k]) => (counts.get(k) ?? 0) > 0)
      const active: Kind = kind !== 'all' && (counts.get(kind) ?? 0) > 0 ? kind : 'all'
      const shown = alive.filter(d => active === 'all' || kindOf(d.path) === active)
      const given = shown.filter(d => d.src === 'send' || d.src === 'mention')
      const givenSet = new Set(given.map(d => d.path))
      const made = shown.filter(d => !givenSet.has(d.path))
      const goneList = mine.filter(d => gone.has(d.path))
      const older = records.filter(d => sid === '' || d.sid !== sid)

      const actions = (d: MapleDeskDelivery, tag: string) => (
        <Box flexDirection="row" gap="sm" flexWrap="wrap">
          {iconBtn(`${tag}fx:${d.path}`, '📂 访达', () => run(o, ['open', '-R', d.path]))}
          {iconBtn(`${tag}sd:${d.path}`, '✉ 引用', () =>
            fillPrompt(o, `请看一下这个文件：${d.path}`, baseName(d.path)),
          )}
        </Box>
      )
      // 图标视图（仿访达）：固定大小的格子，侧栏越宽一行越多；
      // 无边框，悬停出现圆角底色和操作按钮。
      const tile = (d: MapleDeskDelivery, tag: string) => {
        const scope = `t:${tag}:${hashKey(d.path)}`

        return (
          <Box
            key={`tile:${tag}:${d.path}`}
            flexDirection="column"
            alignItems="center"
            width={TILE_W}
            minWidth={0}
            overflow="hidden"
            paddingX="xs"
            borderStyle="round"
            borderColor="rgba(0,0,0,0)"
            hover={{ backgroundColor: HOVER, borderColor: HOVER, scope }}
          >
            {picture(d, 34)}
            <Button key={`${tag}op:${d.path}`} plain onPress={() => update($, previewA, () => d.path)}>
              <Text size="caption" color={TEXT} maxLines={2} wrap="truncate-middle" hover={{ color: GOLD, scope }}>
                {baseName(d.path)}
              </Text>
            </Button>
            {/* 两个图标一直占位，平时变暗，悬停时变亮：不跳动 */}
            <Box flexDirection="row">
              <Button
                key={`${tag}fx:${d.path}`}
                plain
                dimColor
                hover={{ color: GOLD, dimColor: false, scope }}
                onPress={() => run(o, ['open', '-R', d.path])}
              >
                📂
              </Button>
              <Button
                key={`${tag}sd:${d.path}`}
                plain
                dimColor
                hover={{ dimColor: false, scope }}
                onPress={() => fillPrompt(o, `请看一下这个文件：${d.path}`, baseName(d.path))}
              >
                ✉
              </Button>
            </Box>
          </Box>
        )
      }
      // 列表视图：一行，图标 + 名字/位置 + 右侧操作。
      const row = (d: MapleDeskDelivery, tag: string) => (
        <Box
          key={`lrow:${tag}:${d.path}`}
          flexDirection="row"
          alignItems="center"
          gap="xs"
          paddingY={0}
          paddingX="xs"
          minWidth={0}
          overflow="hidden"
          hover={{ backgroundColor: HOVER }}
        >
          {picture(d, 22)}
          <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0} overflow="hidden">
            <Button key={`${tag}op:${d.path}`} plain onPress={() => update($, previewA, () => d.path)}>
              <Text color={TEXT} wrap="truncate-middle" hover={{ color: GOLD, underline: true }}>
                {baseName(d.path)}
              </Text>
            </Button>
            {metaLine(metaOf(d), cleanSet.has(d.path) ? RED : GRAY)}
          </Box>
          <Box flexDirection="row" gap="xs" flexShrink={0}>
            {iconBtn(`${tag}fx:${d.path}`, '📂', () => run(o, ['open', '-R', d.path]))}
            {iconBtn(`${tag}sd:${d.path}`, '✉', () =>
              fillPrompt(o, `请看一下这个文件：${d.path}`, baseName(d.path)),
            )}
          </Box>
        </Box>
      )
      const listOf = (list: MapleDeskDelivery[], tag: string) =>
        layout === 'grid' ? (
          <Box flexDirection="row" flexWrap="wrap" width="100%">
            {list.map(d => tile(d, tag))}
          </Box>
        ) : (
          <Box flexDirection="column">{list.map(d => row(d, tag))}</Box>
        )
      const madeShown = made.slice(0, limit)
      wantThumbs(o, [...given.slice(0, 40), ...madeShown].map(d => d.path))

      const groups = new Map<string, MapleDeskDelivery[]>()
      for (const d of older) {
        groups.set(d.sid ?? '', [...(groups.get(d.sid ?? '') ?? []), d])
      }
      const hqL = hq.toLowerCase()
      const hitsOld = hq === '' ? [] : [...new Map(older.filter(d => d.path.toLowerCase().includes(hqL)).map(d => [d.path, d])).values()]
      const ordered = [...groups.entries()]
        .sort((x, y) => Math.max(...y[1].map(d => d.at)) - Math.max(...x[1].map(d => d.at)))
        .slice(0, 5)

      const toggles = (
        <Box flexDirection="row" gap="xs" flexShrink={0}>
          {navTab('lay:grid', '▦', layout === 'grid', () => update($, layoutA, () => 'grid'), true)}
          {navTab('lay:list', '☰', layout === 'list', () => update($, layoutA, () => 'list'), true)}
        </Box>
      )
      const toolbar =
        present.length > 1 ? (
          <Box flexDirection="row" flexWrap="wrap" gap="xs" paddingBottom="xs">
            {navTab('k:all', `全部 ${alive.length}`, active === 'all', () => o.set.kind('all'), true)}
            {present.map(([k, label, icon]) =>
              navTab(`k:${k}`, `${icon} ${label} ${counts.get(k) ?? 0}`, active === k, () => o.set.kind(k), true),
            )}
          </Box>
        ) : null

      return (
        <Box flexDirection="column">
          <Box flexDirection="row" alignItems="center" justifyContent="space-between" gap="sm" paddingBottom="xs">
            <Box flexDirection="row" alignItems="center" gap="sm" flexShrink={1} minWidth={0} flexWrap="wrap">
              <Box flexShrink={0}>
                <Text size="footnote" weight="semibold" color={GOLD} tabular>
                  {`${alive.filter(d => d.src === 'send' || d.src === 'mention').length}交付`}
                </Text>
              </Box>
              <Box flexShrink={0}>
                <Text size="footnote" color={GRAY} tabular>
                  {`${alive.filter(d => d.src !== 'send' && d.src !== 'mention').length}过程`}
                </Text>
              </Box>
              {cleanable.length > 0 && (
                <Box flexShrink={0}>
                  <Text size="footnote" color={RED} tabular>
                    {`${cleanable.length}待清理`}
                  </Text>
                </Box>
              )}
            </Box>
            {mine.length > 0 && <Box flexShrink={0}>{toggles}</Box>}
          </Box>
          {mine.length > 0 && toolbar}
          {mine.length === 0 &&
            panel(empty(collecting ? '正在读取本对话的记录……' : '这个对话还没有产出文件。'))}

          {given.length > 0 &&
            panel(
              <Box flexDirection="column">
                {sectionHead('已交付给你', given.length, '你该看的成品，点名字预览')}
                {listOf(given.slice(0, 40), 'g')}
              </Box>,
              'rgba(217,119,87,0.45)',
            )}

          {made.length > 0 &&
            panel(
              <Box flexDirection="column">
                {sectionHead('过程文件', made.length)}
                {listOf(madeShown, 'm')}
                {more('more-made', made.length, madeShown.length, () => o.set.limit(limit + PAGE))}
              </Box>,
            )}

          {goneList.length > 0 &&
            panel(
              <Box flexDirection="column">
                {sectionHead('已移动或删除', goneList.length)}
                {goneList.slice(0, 8).map(d => (
                  <Box flexDirection="column" paddingY="xs" paddingLeft={INSET} minWidth={0}>
                    <Text color={GRAY} strikethrough wrap="truncate-middle">
                      {baseName(d.path)}
                    </Text>
                    <Text size="caption" color={GRAY} wrap="truncate-start">
                      {shortDir(d.path)}
                    </Text>
                  </Box>
                ))}
              </Box>,
            )}

          {older.length > 0 && (
            <Box
              key="row:history"
              marginTop="xs"
              paddingX="sm"
              backgroundColor={CARD}
              hover={{ backgroundColor: HOVER }}
            >
              <Button key="history" plain onPress={() => o.set.historyOpen(!historyOpen)}>
                <Text size="footnote" color={DIM} hover={{ color: GOLD }}>
                  {`${historyOpen ? '▾' : '▸'}  其他对话的交付 · ${older.length}`}
                </Text>
              </Button>
            </Box>
          )}
          {historyOpen && (
            <Box marginTop="xs">
              <Input
                key="hq"
                label="找文件"
                placeholder="按文件名或目录，搜其他对话的交付"
                value={hq}
                submitLabel="搜索"
                onSubmit={v => {
                  void update($, hqA, () => v.trim())
                }}
              />
            </Box>
          )}
          {historyOpen &&
            hq !== '' &&
            panel(
              <Box flexDirection="column">
                {sectionHead('搜索结果', hitsOld.length)}
                {hitsOld.length === 0 && empty('没有匹配的文件，换个词试试。')}
                {hitsOld.slice(0, 30).map(d =>
                  item(`hs:${d.path}`, baseName(d.path), `${fmtAgo(d.at, now)} · ${shortDir(d.path)}`, () =>
                    update($, previewA, () => d.path),
                  ),
                )}
              </Box>,
            )}
          {historyOpen &&
            hq === '' &&
            ordered.map(([id, items]) =>
              panel(
                <Box flexDirection="column">
                  {sectionHead(
                    `${id === '' ? '更早' : `对话 ${id.slice(0, 6)}`} · ${fmtTime(
                      Math.max(...items.map(d => d.at)),
                      now,
                    )}`,
                    items.length,
                  )}
                  {items.slice(0, 8).map(d =>
                    item(`h:${id}:${d.path}`, baseName(d.path), shortDir(d.path), () =>
                      update($, previewA, () => d.path),
                    ),
                  )}
                </Box>,
              ),
            )}
        </Box>
      )
    }


    // ================= 文件预览 =================
    const previewView = async (path: string) => {
      const k = kindOf(path)
      const label = KIND_LABEL.find(([kk]) => kk === k)?.[1] ?? '文件'
      const here = await o.exists(path).catch(() => false)
      let text = ''
      if (here && (k === 'md' || k === 'code')) {
        try {
          text = await o.read(path)
        } catch {
          text = ''
        }
      }
      const lines = text.split('\n')
      const maxLines = k === 'md' ? 120 : 80
      const shownText = lines.slice(0, maxLines).join('\n').slice(0, 9000)
      const cut = Math.max(0, lines.length - maxLines)
      const st = STATS.get(path)
      wantThumbs(o, [path])
      const why = cleanupReason(path)
      const sizeText = st !== undefined && st.size > 0 ? ` · ${fmtSize(st.size)}` : ''
      const d: MapleDeskDelivery = { path, at: st?.mtimeMs ?? now, src: 'edit' }
      const key = `p:${path}`

      return (
        <Box flexDirection="column">
          {chipBar('pv:top', [
            { k: 'back', label: '‹ 返回成品', gold: true, fn: () => update($, previewA, () => '') },
            { k: 'kind', label },
          ])}
          {panel(
            <Box flexDirection="column" gap="sm">
              <Box flexDirection="row" gap="md" alignItems="center">
                {picture(d, 48)}
                <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0} overflow="hidden">
                  <Text size="heading" weight="bold" color={TEXT} wrap="truncate-middle">
                    {baseName(path)}
                  </Text>
                  <Text size="caption" color={GRAY}>
                    {`${label}${sizeText} · ${fmtAgo(d.at, now)}`}
                  </Text>
                </Box>
              </Box>
              {metaLine(path)}
              {here && (
                <Box flexDirection="row" flexWrap="wrap" gap="xs">
                  <Button key="pv:open" variant="primary" onPress={() => run(o, ['open', path])}>
                    ↗ 打开
                  </Button>
                  <Button key="pv:fx" variant="secondary" onPress={() => run(o, ['open', '-R', path])}>
                    📂 访达
                  </Button>
                  <Button
                    key="pv:send"
                    variant="secondary"
                    onPress={() => fillPrompt(o, `请看一下这个文件：${path}`, baseName(path))}
                  >
                    ✉ 引用到对话
                  </Button>
                  <Button key="pv:copy" variant="secondary" onPress={() => copyPath(o, path)}>
                    ⎘ 复制路径
                  </Button>
                </Box>
              )}
              {here && why !== '' && (
                <Box flexDirection="row" alignItems="center" gap="sm">
                  <Text size="caption" color={RED}>{`像是${why}`}</Text>
                  {iconBtn(
                    'pv:trash',
                    armed(key) ? '再点一次，移入废纸篓' : '🗑 移入废纸篓',
                    () => pressTrash(key, [{ path, reason: why }]),
                    armed(key) ? RED : DIM,
                  )}
                </Box>
              )}
            </Box>,
          )}
          {!here && panel(empty('这个文件已经不在原位置了，可能被移动或清理过。'))}
          {here && k === 'image' && (
            <Box flexDirection="column" marginTop="xs">
              {imageBlock(path, baseName(path), 0)}
            </Box>
          )}
          {text !== '' && (
            <Box flexDirection="column" marginTop="xs" paddingY="xs">
              {k === 'md' ? (
                <Markdown key={`pv:md:${path}`} text={obsidianToMarkdown(shownText, { byKey: new Map(), byName: new Map() }).text} />
              ) : (
                <Markdown key={`pv:code:${path}`} text={'```' + extOf(path) + '\n' + shownText.replace(/```/g, '~~~') + '\n```'} />
              )}
              {cut > 0 && (
                <Text size="caption" color={GRAY}>
                  {`只显示前 ${maxLines} 行，还有 ${cut} 行，点上面的「打开」看全部`}
                </Text>
              )}
            </Box>
          )}
        </Box>
      )
    }

    // ================= 待清理（整理页顶部） =================
    const cleanupPanel = () => {
      const items = cleanable.map(x => ({ path: x.d.path, reason: x.why }))
      const allKey = 'all'

      return (
        <Box flexDirection="column">
          {panel(
            <Box flexDirection="column">
              {sectionHead(
                '待清理的文件',
                items.length,
                '备份、临时、开发副本 · 只进废纸篓，可恢复',
                items.length > 1
                  ? iconBtn(
                      'clean:all',
                      armed(allKey) ? '再点确认' : '🗑 全部',
                      () => pressTrash(allKey, items),
                      armed(allKey) ? RED : DIM,
                    )
                  : undefined,
              )}
              {items.length === 0 && empty('没有，很干净。')}
              {cleanable.slice(0, 8).map(({ d, why }) => (
                <Box
                  key={`cl:${d.path}`}
                  flexDirection="row"
                  alignItems="center"
                  gap="sm"
                  paddingY="xs"
                  minWidth={0}
                  overflow="hidden"
                  hover={{ backgroundColor: HOVER }}
                >
                  <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0} overflow="hidden">
                    <Button key={`cl:op:${d.path}`} plain onPress={() => update($, previewA, () => d.path).then(() => update($, tabA, () => 'delivery'))}>
                      <Text color={TEXT} wrap="truncate-middle" hover={{ color: GOLD, underline: true }}>
                        {baseName(d.path)}
                      </Text>
                    </Button>
                    {metaLine(`${metaOf(d)} · ${shortDir(d.path)}`)}
                  </Box>
                  {iconBtn(
                    `cl:rm:${d.path}`,
                    armed(`p:${d.path}`) ? '确认？' : '🗑',
                    () => pressTrash(`p:${d.path}`, [{ path: d.path, reason: why }]),
                    armed(`p:${d.path}`) ? RED : DIM,
                  )}
                </Box>
              ))}
              {items.length > 8 && (
                <Box paddingLeft={INSET} paddingTop="xs">
                  <Text size="caption" color={GRAY}>{`另有 ${items.length - 8} 个`}</Text>
                </Box>
              )}
            </Box>,
            items.length > 0 ? 'rgba(200,80,60,0.45)' : LINE,
          )}
          {trashed.length > 0 &&
            panel(
              <Box flexDirection="column">
                {sectionHead('最近已清理', trashed.length, '在废纸篓里可以恢复；记录保存在插件数据里')}
                {trashed.slice(0, 3).map(p => (
                  <Box key={`tr:${p}`} paddingLeft={INSET} minWidth={0}>
                    <Text size="caption" color={GRAY} wrap="truncate-middle">
                      {baseName(p)}
                    </Text>
                  </Box>
                ))}
                {iconBtn('tr:open', '📂 打开废纸篓', () => run(o, ['open', `${HOME}/.Trash`]))}
              </Box>,
            )}
        </Box>
      )
    }

    // ================= 笔记详情 =================
    const detailView = (n: Note, g: Graph) => {
      const outs = (g.out.get(n.path) ?? [])
        .map(p => g.byPath.get(p))
        .filter((x): x is Note => x !== undefined)
      const lost = g.broken.get(n.path) ?? []
      const ins = (g.inbound.get(n.path) ?? [])
        .map(p => g.byPath.get(p))
        .filter((x): x is Note => x !== undefined)
      const heads = n.headings
      const needReview = /需复核/.test(n.review)
      const crumbs = n.dir === '' ? [] : n.dir.split('/')
      const BODY_MAX = 60000
      // 正文第一行的一级标题和上面的大标题重复，去掉
      let bodyText = n.body.replace(/^\s*\n/, '')
      const first = /^# +(.+)\n?/.exec(bodyText)
      if (first !== null && first[1]!.replace(/[*_`]/g, '').trim() === n.title.trim()) {
        bodyText = bodyText.slice(first[0].length)
      }
      const bodyCut =
        bodyText.length > BODY_MAX ? `${bodyText.slice(0, BODY_MAX)}\n\n……（正文太长，已截断，完整内容请在 Obsidian 打开）` : bodyText
      // 单独成行的图片嵌入（![[图.png]]）拆出来真的画图，其余文字照常渲染
      type Seg = { text: string } | { img: string }
      const segs: Seg[] = []
      {
        let buf: string[] = []
        for (const ln of bodyCut.split('\n')) {
          const m = /^\s*!\[\[([^\]|#]+\.(?:png|jpe?g|gif|webp|heic|bmp))(?:\|[^\]]*)?\]\]\s*$/i.exec(ln)
          if (m === null) {
            buf.push(ln)
          } else {
            if (buf.length > 0) {
              segs.push({ text: buf.join('\n') })
              buf = []
            }
            segs.push({ img: m[1]!.trim() })
          }
        }
        if (buf.length > 0) {
          segs.push({ text: buf.join('\n') })
        }
      }
      const imgBlock = (ref: string, k: number) => imageBlock(n.path, ref, k)
      const mdLinkPress = (link: { href: string }) => {
        if (!link.href.startsWith(NOTE_HREF)) {
          return
        }

        return openNote(o, decodeURIComponent(link.href.slice(NOTE_HREF.length)))
      }
      const PILL = 'rgba(127,127,127,0.22)'
      const pill = (key: string, t: string, color: string = TEXT) => (
        <Text key={key} backgroundColor={PILL} color={color} size="caption">
          {` ${t} `}
        </Text>
      )
      // 点路径的某一级：回到目录视图并展开到那个文件夹
      const gotoDir = async (depth: number) => {
        const dirs = crumbs.slice(0, depth).map((_, k) => crumbs.slice(0, k + 1).join('/'))
        await Promise.all([
          o.set.stack([]),
          o.set.kbView('tree'),
          o.set.openDirs([...new Set([...openDirs, ...dirs])]),
          o.set.limit(300),
        ])
      }
      // 次要信息统一：小字、灰色，不抢正文
      const quietHead = (key: string, title: string, count: number) => (
        <Box key={`qh:${key}`} flexDirection="row" alignItems="center" gap="sm" paddingTop="xs">
          <Text size="caption" weight="semibold" color={GRAY}>
            {title}
          </Text>
          <Text size="caption" color={GRAY} tabular>
            {`${count}`}
          </Text>
        </Box>
      )
      const quietRow = (key: string, label: string, onPress: () => Promise<unknown>, indent = 0, color: string = DIM) => (
        <Box key={`row:${key}`} paddingLeft={indent} minWidth={0} overflow="hidden" hover={{ backgroundColor: HOVER }}>
          <Button key={key} plain onPress={onPress}>
            <Text size="footnote" color={color} wrap="truncate-end" hover={{ color: GOLD, underline: true }}>
              {label}
            </Text>
          </Button>
        </Box>
      )

      return (
        <Box flexDirection="column">
          {chipBar(
            'detail:top',
            [
              { k: 'back', label: stack.length > 1 ? '‹ 上一篇' : '‹ 返回', gold: true, fn: () => o.set.stack(stack.slice(0, -1)) },
              { k: 'root', label: '🗂 知识库', fn: () => gotoDir(0) },
              ...crumbs.map((c, k) => ({ k: `c${k}`, label: c, fn: () => gotoDir(k + 1) })),
            ],
            2,
          )}

          {/* 标题 + 一行属性（状态、日期、标签），紧凑 */}
          <Text size="title" weight="bold" color={TEXT}>
            {n.title}
          </Text>
          <Box flexDirection="row" flexWrap="wrap" alignItems="center" gap="xs" paddingY="xs">
            {n.status !== '' && pill('st', n.status)}
            <Text size="caption" color={GRAY}>
              {dayText(n)}
            </Text>
            {needReview && pill('rv', '需复核', RED)}
            {n.tags.map(t => pill(`tag:${t}`, `#${t}`, GOLD))}
          </Box>
          <Box flexDirection="row" flexWrap="wrap" gap="xs" paddingY="xs">
            <Button key="obs" variant="primary" onPress={() => run(o, ['open', obsidianUrl(n.rel)])}>
              ↗ 在 Obsidian 打开
            </Button>
            <Button key="send" variant="secondary" onPress={() => fillPrompt(o, kbRefMessage(n.title, n.path), n.title)}>
              ✉ 发给我
            </Button>
            <Button key="fx" variant="secondary" onPress={() => run(o, ['open', '-R', n.path])}>
              📂 访达
            </Button>
          </Box>

          {/* 正文：整页最亮、最大的部分，不加边框；双链可点 */}
          <Box flexDirection="column" paddingY="sm" overflow="hidden">
            {bodyText.trim() === ''
              ? empty('这篇是空的。')
              : segs.map((sg, k) => {
                  if ('img' in sg) {
                    return imgBlock(sg.img, k)
                  }
                  if (sg.text.trim() === '') {
                    return null
                  }
                  const md = obsidianToMarkdown(sg.text, g)

                  return (
                    <Markdown
                      key={`md:${n.path}:${k}`}
                      text={md.text}
                      pressableLinks={md.hrefs}
                      onLinkPress={mdLinkPress}
                    />
                  )
                })}
          </Box>

          {/* 关联信息：小字灰色，放在正文下面，一张安静的卡片 */}
          {panel(
            <Box flexDirection="column">
              {heads.length > 1 && (
                <Box flexDirection="column" paddingBottom="xs">
                  {quietHead('ol', '大纲 · 点小节把这一节发给我', heads.length)}
                  {heads.slice(0, limit).map((hd, i) =>
                    quietRow(
                      `sec:${i}`,
                      `${hd.level > 1 ? '└ ' : ''}${hd.text}`,
                      () => fillPrompt(o, kbRefMessage(n.title, n.path, hd.text), hd.text),
                      Math.max(0, hd.level - 1) * 2,
                    ),
                  )}
                </Box>
              )}
              <Box flexDirection="column" paddingBottom="xs">
                {quietHead('out', '↗ 出链', outs.length + lost.length)}
                {outs.length + lost.length === 0 && (
                  <Text size="caption" color={GRAY}>
                    没有
                  </Text>
                )}
                {outs.slice(0, limit).map(x => quietRow(`out:${x.path}`, x.title, () => openNote(o, x.path)))}
                {lost.slice(0, 10).map(t => (
                  <Text key={`lost:${t}`} color={RED} size="caption">{`[[${t}]] · 找不到这篇`}</Text>
                ))}
              </Box>
              <Box flexDirection="column">
                {quietHead('in', '↙ 反向链接', ins.length)}
                {ins.length === 0 && (
                  <Text size="caption" color={GRAY}>
                    没有
                  </Text>
                )}
                {ins.slice(0, limit).map(x => quietRow(`in:${x.path}`, x.title, () => openNote(o, x.path)))}
              </Box>
            </Box>,
          )}
        </Box>
      )
    }

    // ================= 知识库 =================
    const kbPage = (i: Index) => {
      const q = query.trim()
      const searchBox = (
        <Box flexDirection="column" gap="xs" paddingBottom="xs">
          <Input
            key="q"
            label="搜索"
            placeholder="搜标题、路径或正文"
            value={q}
            submitLabel="搜索"
            onSubmit={v => {
              void Promise.all([o.set.query(v.trim()), o.set.limit(PAGE)])
            }}
          />
          {q !== '' && (
            <Button key="clear" plain onPress={() => o.set.query('')}>
              <Text size="footnote" color={SUB}>{`清除「${q}」`}</Text>
            </Button>
          )}
        </Box>
      )

      if (q !== '') {
        const hits = search(i.notes, q)

        return (
          <Box flexDirection="column">
            {searchBox}
            {section('🔍 搜索结果', hits.length)}
            {hits.length === 0 && empty('没有匹配的笔记，换个词试试。')}
            {hits.slice(0, limit).map(hit =>
              openNoteRow(hit.note, 's', hit.snippet !== '' ? hit.snippet : hit.note.dir),
            )}
            {more('more-s', hits.length, Math.min(limit, hits.length), () => o.set.limit(limit + PAGE))}
          </Box>
        )
      }

      const views = (
        <Box flexDirection="row" gap="xs" marginTop="xs" marginBottom="xs">
          {navTab('v:tree', '目录', kbView === 'tree', () => o.set.kbView('tree'), true)}
          {navTab('v:recent', '最近', kbView === 'recent', () => o.set.kbView('recent'), true)}
          {navTab('v:tags', '标签', kbView === 'tags', () => o.set.kbView('tags'), true)}
        </Box>
      )
      let body

      if (kbView === 'recent') {
        const sorted = [...i.notes].sort((a, b) => dayMs(b) - dayMs(a))
        body = (
          <Box flexDirection="column" paddingTop="sm">
            {sorted.slice(0, limit).map(n => openNoteRow(n, 'r', `${dayText(n)} · ${n.dir || '根目录'}`))}
            {more('more-r', sorted.length, Math.min(limit, sorted.length), () => o.set.limit(limit + PAGE))}
          </Box>
        )
      } else if (kbView === 'tags') {
        const open = new Set(openTags)
        const tags = [...i.tagMap.entries()].sort(
          (a, b) => b[1].length - a[1].length || (a[0] < b[0] ? -1 : 1),
        )
        body = (
          <Box flexDirection="column" paddingTop="sm">
            {tags.slice(0, limit).map(([t, list]) => (
              <Box flexDirection="column">
                <Box key={`row:tag:${t}`} hover={{ backgroundColor: HOVER }} flexDirection="row" alignItems="center" justifyContent="space-between" gap="xs" paddingY="xs">
                  <Button
                    key={`tag:${t}`}
                    plain
                    onPress={() =>
                      o.set.openTags(open.has(t) ? openTags.filter(x => x !== t) : [...openTags, t])
                    }
                  >
                    <Text color={open.has(t) ? GOLD : TEXT} weight="medium">
                      {`${open.has(t) ? '▾' : '▸'}  #${t}`}
                    </Text>
                  </Button>
                  <Text size="caption" color={GRAY} tabular>
                    {`${list.length}`}
                  </Text>
                </Box>
                {open.has(t) && (
                  <Box flexDirection="column" paddingLeft="md" paddingBottom="sm">
                    {list.slice(0, 30).map(n => openNoteRow(n, `t${t}`, n.dir))}
                  </Box>
                )}
              </Box>
            ))}
            {more('more-t', tags.length, Math.min(limit, tags.length), () => o.set.limit(limit + PAGE))}
          </Box>
        )
      } else {
        const open = new Set(openDirs)
        const rows: ({ dir: string; depth: number } | { note: Note; depth: number })[] = []
        const walk = (d: string, depth: number) => {
          const ch = i.children.get(d)
          if (ch === undefined) {
            return
          }
          // 根目录下的笔记（首页、近期更新）放最前面
          if (d === '') {
            for (const n of ch.notes) {
              rows.push({ note: n, depth })
            }
          }
          for (const sub of ch.dirs) {
            rows.push({ dir: sub, depth })
            if (open.has(sub)) {
              walk(sub, depth + 1)
            }
          }
          if (d !== '') {
            for (const n of ch.notes) {
              rows.push({ note: n, depth })
            }
          }
        }
        walk('', 0)
        body = (
          <Box flexDirection="column">
            {rows.slice(0, limit).map(r =>
              'dir' in r ? (
                // 文件夹：顶层加粗、子层次一级；计数放在名字右边的灰字
                <Box
                  key={`row:d:${r.dir}`}
                  hover={{ backgroundColor: HOVER }}
                  flexDirection="row"
                  alignItems="center"
                  justifyContent="space-between"
                  gap="xs"
                  paddingLeft={r.depth * 2}
                  paddingY={0}
                >
                  <Button
                    key={`d:${r.dir}`}
                    plain
                    onPress={() =>
                      o.set.openDirs(
                        open.has(r.dir) ? openDirs.filter(x => x !== r.dir) : [...openDirs, r.dir],
                      )
                    }
                  >
                    <Text
                      color={open.has(r.dir) ? GOLD : r.depth === 0 ? TEXT : DIM}
                      weight={r.depth === 0 ? 'semibold' : 'medium'}
                      wrap="truncate-end"
                      hover={{ color: GOLD }}
                    >
                      {`${open.has(r.dir) ? '▾' : '▸'}  ${FOLDER_EMOJI[r.dir] ?? (open.has(r.dir) ? '📂' : '📁')} ${baseName(r.dir)}`}
                    </Text>
                  </Button>
                  <Text size="caption" color={GRAY} tabular>
                    {`${i.counts.get(r.dir) ?? 0}`}
                  </Text>
                </Box>
              ) : (
                // 笔记：小一号、无箭头，用一个点和文件夹区分
                <Box
                  key={`row:f:${r.note.path}`}
                  hover={{ backgroundColor: HOVER }}
                  minWidth={0}
                  overflow="hidden"
                  paddingLeft={r.depth === 0 && !r.note.dir ? 0 : r.depth * 2 + 3}
                  paddingY={0}
                >
                  <Button key={`f:${r.note.path}`} plain onPress={() => openNote(o, r.note.path)}>
                    <Text size="footnote" color={DIM} wrap="truncate-end" hover={{ color: GOLD, underline: true }}>
                      {`·  ${!hasEmoji(r.note.title) && ROOT_NOTE_EMOJI[r.note.name] !== undefined ? `${ROOT_NOTE_EMOJI[r.note.name]} ` : ''}${r.note.title}`}
                    </Text>
                  </Button>
                </Box>
              ),
            )}
            {more('more-d', rows.length, Math.min(limit, rows.length), () => o.set.limit(limit + PAGE))}
          </Box>
        )
      }

      return (
        <Box flexDirection="column">
          {intro(`${i.notes.length} 篇笔记 · 点开看大纲和链接，整篇或单节发给我`)}
          {searchBox}
          {views}
          {panel(body)}
        </Box>
      )
    }

    // ================= 整理（原「双链」「概览」合并） =================
    const tidyPage = (i: Index) => {
      const g = i.graph
      const review = i.notes.filter(n => /需复核/.test(n.review)).sort((a, b) => dayMs(a) - dayMs(b))
      const lostNotes = i.notes.filter(n => (g.broken.get(n.path)?.length ?? 0) > 0)
      const orphans = g.orphans
      const week = i.notes
        .filter(n => now - dayMs(n) <= 7 * 86_400_000)
        .sort((a, b) => dayMs(b) - dayMs(a))
      const todo = review.length + lostNotes.length + orphans.length
      const task = (
        key: string,
        title: string,
        hint: string,
        list: Note[],
        meta: (n: Note) => string,
        warn = false,
      ) => (
        <Box
          flexDirection="column"
          marginTop="xs"
          borderStyle="round"
          borderColor={list.length > 0 && warn ? 'rgba(200,80,60,0.45)' : LINE}
          backgroundColor={CARD}
          overflow="hidden"
          paddingX="sm"
          paddingY="xs"
        >
          <Box flexDirection="row" alignItems="center" justifyContent="space-between">
            <Box flexDirection="row" gap="xs" alignItems="center">
              <Text color={list.length > 0 && warn ? RED : GOLD} weight="bold">▍</Text>
              <Text weight="semibold" color={TEXT}>
                {title}
              </Text>
            </Box>
            <Text weight="bold" color={list.length > 0 ? (warn ? RED : GOLD) : GRAY} tabular>
              {`${list.length}`}
            </Text>
          </Box>
          <Box paddingBottom="xs" minWidth={0} flexShrink={1}>
            <Text size="caption" color={GRAY} wrap="wrap">
              {hint}
            </Text>
          </Box>
          {list.length === 0 && empty('没有，很好。')}
          {list.slice(0, 5).map(n =>
            item(`${key}:${n.path}`, n.title, meta(n), () => openNote(o, n.path), {
              metaColor: warn ? RED : GRAY,
            }),
          )}
          {list.length > 5 && (
            <Box paddingLeft={INSET} paddingTop="xs">
              <Text size="caption" color={GRAY}>{`另有 ${list.length - 5} 篇`}</Text>
            </Box>
          )}
        </Box>
      )

      return (
        <Box flexDirection="column">
          <Box flexDirection="row" gap="md" paddingTop="sm" paddingX="xs">
            <Text size="footnote" weight="semibold" color={todo > 0 ? GOLD : GRAY} tabular>
              {`${todo} 篇待处理`}
            </Text>
            <Text size="footnote" color={GRAY} tabular>
              {`${week.length} 篇本周更新`}
            </Text>
          </Box>
          {task('rv', '⏳ 内容可能过时', '标了「需复核」，核对后更新日期', review, n => `${dayText(n)} · ${n.dir}`)}
          {task(
            'bk',
            '🔗 链接失效',
            '目标笔记不存在，改名或删链接',
            lostNotes,
            n => (g.broken.get(n.path) ?? []).slice(0, 2).map(t => `[[${t}]]`).join(' '),
            true,
          )}
          {task('or', '🏝 没有和别的笔记连起来', '加进相关目录页，方便找到', orphans, n => n.dir || '根目录')}
          {section('🕒 本周更新', week.length)}
          {week.slice(0, 6).map(n => openNoteRow(n, 'wk', `${dayText(n)} · ${n.dir}`))}
          <Box marginTop="sm">
            <Text size="caption" color={GRAY}>
              {`${i.notes.length} 篇 · ${g.linkCount} 条双链 · ${i.tagMap.size} 个标签 · 私人记录已排除`}
            </Text>
          </Box>
        </Box>
      )
    }

    // ================= 组装 =================
    let body
    const note = idx === undefined || selected === undefined ? undefined : idx.graph.byPath.get(selected)
    if (tab === 'delivery') {
      body = preview !== '' ? await previewView(preview) : deliveryView()
    } else if (idx !== undefined && note !== undefined) {
      body = detailView(note, idx.graph)
    } else if (tab === 'tidy') {
      body = (
        <Box flexDirection="column">
          {cleanupPanel()}
          {idx !== undefined
            ? tidyPage(idx)
            : info.status === 'error'
              ? empty(`知识库读取失败：${info.error}`)
              : empty(info.status === 'loading' ? '正在读取知识库……' : '准备读取知识库……')}
        </Box>
      )
    } else if (idx === undefined) {
      body =
        info.status === 'error' ? (
          <Box flexDirection="column" gap="sm">
            <Text color={RED}>{`知识库读取失败：${info.error}`}</Text>
            <Button key="retry" variant="primary" onPress={() => buildIndex(o)}>
              重试
            </Button>
          </Box>
        ) : (
          empty(info.status === 'loading' ? '正在读取知识库……' : '准备读取知识库……')
        )
    } else {
      body = kbPage(idx)
    }

    const tabs: [MapleDeskTab, string, number][] = [
      ['delivery', '成品', 0],
      ['kb', '知识库', 0],
      ['tidy', '整理', cleanable.length],
    ]
    const syncText =
      tab === 'delivery'
        ? synced > 0
          ? `已同步 ${fmtClock(synced)}`
          : '正在同步……'
        : info.at > 0
          ? `已索引 ${fmtClock(info.at)}`
          : ''

    return (
      <Box flexDirection="column" paddingX="sm">
        <Box flexDirection="row" alignItems="center" justifyContent="space-between">
          <Box flexDirection="row" gap="xs" flexWrap="wrap">
            {tabs.map(([id, label, n]) =>
              navTab(`tab:${id}`, n > 0 ? `${label} ${n}` : label, tab === id, async () => {
                await update($, previewA, () => '')
                await goTab(o, id)
              }),
            )}
          </Box>
        </Box>
        {body}
        {syncText !== '' && (
          <Box paddingTop="xs" paddingX="xs" flexDirection="row" alignItems="center" gap="md">
            <Text size="caption" color={GRAY}>
              {tab === 'delivery' ? `${syncText} · 自动检查` : syncText}
            </Text>
            {iconBtn('refresh', '↻ 刷新', () =>
              tab === 'delivery' ? collect(o, true).then(() => refreshMissing(o)) : buildIndex(o),
            )}
          </Box>
        )}
      </Box>
    )
  })
}
