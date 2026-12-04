import type { On } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'

import { commandPaths, configureDesk, buildGraph, isExcludedRel, kbMessage, linkTarget, obsidianUrl, parseNote } from './lib.js'

const VAULT = '/mock/ObsidianVault'
configureDesk({ vaultPath: VAULT, vaultName: 'ObsidianVault', privatePrefix: 'Private' })

const PANE = {
  plugin: 'maple-desk',
  component: 'Pane',
  requestId: 'maple-desk',
  props: {
    title: '小枫叶工作台',
    isFocused: false,
    bodyColumns: 40,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 20 },
    view: {},
  },
} as const

type Dir = { [name: string]: Dir | string }

// 内存里的小知识库：根目录、一个普通文件夹、被排除的私人记录与 .obsidian。
const FILES: Dir = {
  '首页.md': '---\nstatus: 现行\ntags: [导航]\nupdated: 2026-11-28\n---\n# 首页\n\n[[笔记甲|甲]] [[笔记乙#小节]] [[不存在的笔记]]\n',
  '孤岛.md': '# 孤岛\n\n谁也不连它。\n',
  AI: {
    '笔记甲.md':
      '---\nstatus: 参考\ntags:\n  - AI\nreview: 需复核\n---\n# 笔记甲\n\n## 小节一\n内容一\n\n## 小节二\n内容二\n[[首页]]\n',
    '笔记乙.md': '# 笔记乙\n\n## 小节\n正文 [[首页]]\n',
  },
  Private: { Diary: { '日记.md': '# 秘密日记\n\n不该被看见\n' } },
  '.obsidian': { 'app.json': '{}' },
}

function at(tree: Dir, path: string): Dir | string | undefined {
  let cur: Dir | string | undefined = tree
  for (const seg of path.split('/').filter(s => s !== '')) {
    cur = typeof cur === 'object' ? cur[seg] : undefined
  }

  return cur
}

type World = { cmds: string[][]; made: Set<string> }

const TX = '/t/会话.jsonl'

function fakeFs(
  on: On,
  reads: string[],
  world: World = { cmds: [], made: new Set() },
  sid = 'S1',
  transcript = '',
) {
  mock.env(on, { HOME: '/mock', MAPLE_DESK_VAULT: VAULT })
  on('session.id', () => ({ value: sid }))
  on('session.cwd', () => ({ value: '/work' }))
  on('session.info', () => ({ value: { transcriptPath: TX, scratchpadDir: '/tmp/pad' } as never }))
  on('fs.stat', (_, e) => ({
    value: {
      kind: 'file' as const,
      size: e.path === TX ? transcript.length : 1,
      mtimeMs: 1000,
      isLink: false,
    },
  }))
  on('process.run', (_, e) => {
    world.cmds.push([...e.argv])
    // 模拟 sips / qlmanage 产出文件
    if (e.argv[0] === 'qlmanage') {
      world.made.add(`${e.argv[5]}/${(e.argv[6] ?? '').split('/').pop()}.png`)
    }
    if (e.argv[0] === 'sips') {
      world.made.add(e.argv[e.argv.length - 1] ?? '')
    }

    return {
      value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false },
    }
  })
  const rel = (p: string) => (p.startsWith(VAULT) ? p.slice(VAULT.length) : undefined)
  on('fs.list', (_, e) => {
    const r = rel(e.path)
    const node = r === undefined ? undefined : at(FILES, r)
    if (typeof node !== 'object') {
      return { value: [] }
    }

    return {
      value: Object.entries(node).map(([name, v]) => ({
        name,
        kind: typeof v === 'object' ? ('dir' as const) : ('file' as const),
        size: typeof v === 'string' ? v.length : 0,
        mtimeMs: Date.parse('2026-11-29T10:00:00'),
        isLink: false,
      })),
    }
  })
  on('fs.read', (_, e) => {
    if (e.path === TX) {
      return { value: transcript.slice(e.offset ?? 0, (e.offset ?? 0) + (e.length ?? transcript.length)) }
    }
    reads.push(e.path)
    if (e.as === 'bytes') {
      return { value: { base64: 'QUJDREVG' } }
    }
    const r = rel(e.path)
    const node = r === undefined ? undefined : at(FILES, r)

    return { value: typeof node === 'string' ? node : '' }
  })
  on('fs.exists', (_, e) => ({
    value: !e.path.includes('/已删除/') && (!/\/\.cache\/(thumbs|noteimg)/.test(e.path) || world.made.has(e.path)),
  }))
  return world
}

test('面板能渲染：标签页、交付页空状态', async ($, on) => {
  mock.clock(on, { now: Date.parse('2026-11-30T12:00:00') })
  mock.store(on)
  fakeFs(on, [])

  for (const surface of ['desktop', 'terminal'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    for (const key of ['tab:delivery', 'tab:kb', 'tab:tidy', 'refresh']) {
      expect(await ui.find({ key })).toBeDefined()
    }
    expect(await ui.find({ type: 'Text', text: /这个对话还没有产出文件/ })).toBeDefined()
    await ui.unmount()
  }
})

test('Write 成功后记入交付，并写进持久存储；已删除的变灰', async ($, on) => {
  mock.clock(on, { now: Date.parse('2026-11-30T12:00:00') })
  const mem = new Map<string, unknown>()
  on('store.get', (_, e) => ({ value: mem.get(e.key) }))
  on('store.set', (_, e) => {
    mem.set(e.key, e.value)

    return { value: undefined }
  })
  fakeFs(on, [])
  on('tool.call', () => ({ result: {} }))

  await $.tool.call({ tool: 'Write', file_path: '/work/报告.docx', content: 'x' })
  await $.tool.call({ tool: 'Write', file_path: '/work/已删除/旧稿.pdf', content: 'x' })
  await $.tool.call({ tool: 'Write', file_path: '/work/报告.docx', content: 'y' })

  const stored = mem.get('deliveries') as { path: string; src: string; sid?: string }[]
  expect(stored.map(d => d.path).sort()).toEqual(['/work/已删除/旧稿.pdf', '/work/报告.docx'])
  expect(stored.every(d => d.src === 'write' && d.sid === 'S1')).toBe(true)

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'refresh' }) // 刷新：扫目录并核对文件是否还在
  expect(await ui.find({ type: 'Text', text: /报告\.docx/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /已移动或删除/ })).toBeDefined()
  expect(await ui.find({ key: 'mfx:/work/报告.docx' })).toBeDefined()
  expect(await ui.find({ key: 'mfx:/work/已删除/旧稿.pdf' })).toBeUndefined()
  await ui.unmount()
})

const txLine = (content: unknown[]) =>
  JSON.stringify({ type: 'assistant', timestamp: '2026-11-30T11:00:00Z', message: { content } })

test('从对话记录找交付：发给你的、提到的、写过的分组；临时脚本不算', async ($, on) => {
  const clock = mock.clock(on, { now: Date.parse('2026-11-30T12:00:00') })
  mock.store(on)
  const transcript = [
    txLine([{ type: 'tool_use', name: 'SendUserFile', input: { files: ['/work/交付.docx'] } }]),
    txLine([{ type: 'text', text: '看这里 [图](成片/封面.png:3) 和 `/Users/x/文档/说明.pdf`。' }]),
    txLine([{ type: 'tool_use', name: 'Write', input: { file_path: '/work/草稿.md' } }]),
    txLine([{ type: 'tool_use', name: 'Write', input: { file_path: '/tmp/pad/build.py' } }]),
    JSON.stringify({ type: 'user', message: { content: [{ type: 'text', text: '/work/用户说的.md' }] } }),
  ].join('\n')
  fakeFs(on, [], undefined, 'S1', transcript)

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await clock.advance(1000)
  expect(await ui.find({ key: 'gsd:/work/交付.docx' })).toBeDefined()
  expect(await ui.find({ key: 'gsd:/work/成片/封面.png' })).toBeDefined()
  expect(await ui.find({ key: 'gsd:/Users/x/文档/说明.pdf' })).toBeDefined()
  expect(await ui.find({ key: 'mfx:/work/草稿.md' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /build\.py|用户说的/ })).toBeUndefined()
  await ui.unmount()
})

test('「发给我」把路径填进输入框而不是提交', async ($, on) => {
  const clock = mock.clock(on, { now: Date.parse('2026-11-30T12:00:00') })
  mock.store(on)
  fakeFs(on, [], undefined, 'S1', txLine([{ type: 'tool_use', name: 'SendUserFile', input: { files: ['/work/报告.docx'] } }]))
  on('tool.call', () => ({ result: {} }))
  const filled: string[] = []
  on('prompt.fill', (_, e) => {
    filled.push(e.text)

    return { isFilled: true, text: e.text, cursor: e.text.length }
  })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await clock.advance(1000)
  await ui.press({ key: 'gsd:/work/报告.docx' })
  expect(filled).toEqual(['请看一下这个文件：/work/报告.docx'])
  await ui.unmount()
})

test('双链解析：别名、节、断链、孤立、入链', async () => {
  expect(linkTarget('a|b')).toBe('a')
  expect(linkTarget('a#节')).toBe('a')
  expect(linkTarget('目录/a.md#节|别名')).toBe('目录/a')
  expect(linkTarget('#只有节')).toBeUndefined()
  expect(linkTarget('图.png')).toBeUndefined()

  const mk = (rel: string, text: string) =>
    parseNote({ path: `/v/${rel}`, rel, mtime: 0, text })
  const a = mk('A.md', '# A\n[[B|乙]] [[C#节]] [[缺失]]\n```\n[[代码里]]\n```\n')
  const b = mk('目录/B.md', '# B\n')
  const c = mk('C.md', '# C\n')
  const d = mk('孤.md', '# 孤\n')
  expect(a.links).toEqual(['B', 'C', '缺失'])
  const g = buildGraph([a, b, c, d])
  expect(g.out.get(a.path)).toEqual([b.path, c.path])
  expect(g.broken.get(a.path)).toEqual(['缺失'])
  expect(g.inbound.get(b.path)).toEqual([a.path])
  expect(g.orphans.map(n => n.name)).toEqual(['孤'])
  expect(g.brokenCount).toBe(1)
})

test('整理页：列出需复核、链接失效、孤立笔记', async ($, on) => {
  mock.clock(on, { now: Date.parse('2026-11-30T12:00:00') })
  mock.store(on)
  fakeFs(on, [])

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'tab:tidy' })
  expect(await ui.find({ type: 'Text', text: /链接失效/ })).toBeDefined()
  expect(await ui.find({ key: `or:${VAULT}/孤岛.md` })).toBeDefined()
  expect(await ui.find({ key: `rv:${VAULT}/AI/笔记甲.md` })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /\[\[不存在的笔记\]\]/ })).toBeDefined()
  await ui.unmount()
})

test('私人记录默认被排除：不读、不显示、不计数', async ($, on) => {
  mock.clock(on, { now: Date.parse('2026-11-30T12:00:00') })
  mock.store(on)
  const reads: string[] = []
  fakeFs(on, reads)

  expect(isExcludedRel('Private/Diary/日记.md')).toBe(true)
  expect(isExcludedRel('Notes/文案摘录/a.md')).toBe(false)

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'tab:tidy' })
  expect(await ui.find({ type: 'Text', text: /^4 篇 · / })).toBeDefined() // 4 篇，不含日记
  expect(reads.some(p => p.includes('Private') || p.includes('.obsidian'))).toBe(false)
  expect(await ui.find({ type: 'Text', text: /秘密日记|日记\.md/ })).toBeUndefined()
  await ui.press({ key: 'tab:kb' })
  expect(await ui.find({ type: 'Text', text: /秘密日记|日记\.md/ })).toBeUndefined()
  await ui.unmount()
})

test('知识库搜索、发这节（有字数上限）走 prompt.fill', async ($, on) => {
  mock.clock(on, { now: Date.parse('2026-11-30T12:00:00') })
  mock.store(on)
  fakeFs(on, [])
  const filled: string[] = []
  on('prompt.fill', (_, e) => {
    filled.push(e.text)

    return { isFilled: true, text: e.text, cursor: e.text.length }
  })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'tab:kb' })
  await ui.input({ key: 'q', text: '内容二' })
  const hit = await ui.find({ key: `s:${VAULT}/AI/笔记甲.md` })
  expect(hit).toBeDefined()
  await ui.press({ key: `s:${VAULT}/AI/笔记甲.md` })
  await ui.press({ key: 'sec:2' })
  expect(filled).toHaveLength(1)
  expect(filled[0]).toContain(`${VAULT}/AI/笔记甲.md`)
  expect(filled[0]).toContain('小节二')
  expect(filled[0]).not.toContain('内容二')
  await ui.unmount()
})

test('发送文字：超过 6000 字截断并注明；Obsidian 链接编码', async () => {
  const long = kbMessage('标题', '/p/a.md', '字'.repeat(7000))
  expect(long.startsWith('参考我知识库里的《标题》（/p/a.md）：\n\n')).toBe(true)
  expect(long).toContain('已截断')
  expect(long.split('字').length - 1).toBeLessThan(6100)
  expect(kbMessage('标题', '/p/a.md', '短')).toBe('参考我知识库里的《标题》（/p/a.md）：\n\n短')
  expect(obsidianUrl('AI知识库/甲.md')).toBe(
    'obsidian://open?vault=' + encodeURIComponent('ObsidianVault') + '&file=' + encodeURIComponent('AI知识库/甲'),
  )
})

test('交付页只显示当前对话；旧记录和别的对话进「历史」，默认收起', async ($, on) => {
  mock.clock(on, { now: Date.parse('2026-11-30T12:00:00') })
  const mem = new Map<string, unknown>([
    [
      'deliveries',
      [
        { path: '/old/没有会话号.docx', at: 1000, src: 'write' },
        { path: '/old/别的对话.pdf', at: 2000, src: 'send', sid: 'S0' },
      ],
    ],
  ])
  on('store.get', (_, e) => ({ value: mem.get(e.key) }))
  on('store.set', (_, e) => {
    mem.set(e.key, e.value)

    return { value: undefined }
  })
  fakeFs(on, [])
  on('tool.call', () => ({ result: {} }))

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'tab:kb' }) // 触发一次绘制之外的启动：读出存储里的旧记录
  await ui.press({ key: 'tab:delivery' })
  await $.tool.call({ tool: 'Write', file_path: '/work/本次.md', content: 'x' })

  expect(await ui.find({ type: 'Text', text: /^本次\.md$/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /没有会话号|别的对话/ })).toBeUndefined()
  expect(await ui.find({ key: 'history' })).toBeDefined()
  await ui.press({ key: 'history' })
  expect(await ui.find({ type: 'Text', text: /别的对话\.pdf/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^更早 · / })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /对话 S0/ })).toBeDefined()
  await ui.unmount()
})

const THUMB_CASES = [
  { file: '图.png', has: 'data:image/jpeg;base64,QUJDREVG', not: 'polygon', cmd: 'sips' },
  { file: '片.mp4', has: 'polygon', not: undefined, cmd: 'qlmanage' },
  { file: '说明.pdf', has: 'PDF', not: 'data:image', cmd: undefined },
] as const

for (const c of THUMB_CASES) {
  test(`缩略图：${c.file}`, async ($, on) => {
    const clock = mock.clock(on, { now: Date.parse('2026-11-30T12:00:00') })
    mock.store(on)
    const world = fakeFs(on, [])
    on('tool.call', () => ({ result: {} }))
    await $.tool.call({ tool: 'Write', file_path: `/work/${c.file}`, content: 'x' })

    const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
    await clock.advance(1000)
    await clock.advance(1000)
    const svg = await ui.find({ type: 'Svg' })
    const source = String((svg?.props as { source?: string } | undefined)?.source ?? '')
    expect(source).toContain(c.has)
    if (c.not !== undefined) {
      expect(source).not.toContain(c.not)
    }
    if (c.cmd !== undefined) {
      expect(world.cmds.some(a => a[0] === c.cmd)).toBe(true)
      expect(world.cmds.some(a => a[0] === 'sips' && a.includes('240') && a.includes('jpeg'))).toBe(true)
    }
    await ui.unmount()

    // 终端没有 Svg：文件名照常显示
    const term = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await term.find({ type: 'Text', text: new RegExp(`^${c.file.replace('.', '\\.')}$`) })).toBeDefined()
    expect(await term.find({ type: 'Svg' })).toBeUndefined()
    await term.unmount()
  })
}

test('命令里的产出文件：绝对路径、引号路径、cd 之后的相对路径', async () => {
  const got = commandPaths(
    `cd ~/proj/hooks && python3 build.py "/Users/a/My Docs/报告.docx" > /tmp/out/x.png; cp ../types/a.ts .`,
  )
  expect(got).toContain('/Users/a/My Docs/报告.docx')
  expect(got).toContain('/tmp/out/x.png')
  expect(got).toContain('~/proj/hooks/build.py')
  expect(got).toContain('~/proj/types/a.ts')
})

test('笔记里单独成行的图片嵌入：去找图并生成缩略图', async ($, on) => {
  const clock = mock.clock(on, { now: Date.parse('2026-11-30T12:00:00') })
  mock.store(on)
  ;(FILES.AI as Dir)['笔记丙.md'] = '# 笔记丙\n\n文字\n\n![[附件/图.png]]\n\n结尾\n'
  const world = fakeFs(on, [])
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'tab:kb' })
  await ui.input({ key: 'q', text: '结尾' })
  expect(await ui.find({ key: `s:${VAULT}/AI/笔记丙.md` })).toBeDefined()
  await ui.press({ key: `s:${VAULT}/AI/笔记丙.md` })
  await clock.advance(1000)
  delete (FILES.AI as Dir)['笔记丙.md']
  expect(world.cmds.some(c => c[0] === 'sips' && c.includes(`${VAULT}/AI/附件/图.png`))).toBe(true)
  await ui.unmount()
})
