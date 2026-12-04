import { expect, test } from 'claude-code/testing'

import { buildGraph, NOTE_HREF, obsidianToMarkdown } from './lib.js'
import type { Note } from './lib.js'

const mk = (key: string): Note => ({
  path: `/v/${key}.md`,
  rel: `${key}.md`,
  key,
  name: key.split('/').pop()!,
  dir: '',
  title: key,
  mtime: 0,
  updated: '',
  status: '',
  review: '',
  tags: [],
  headings: [],
  links: [],
  body: '',
})
const g = buildGraph([mk('目录/甲'), mk('乙')])

test('双链、别名、断链、提示块、高亮、嵌入', () => {
  const r = obsidianToMarkdown('见 [[甲]] 和 [[乙|别名]]，[[不存在]]\n> [!tip] 小贴士\n> 内容 ==重点==\n![[a.png]]\n%%注释%%x', g)
  expect(r.text).toContain(`[甲](${NOTE_HREF}`)
  expect(r.text).toContain('[别名](')
  expect(r.text).toContain('*不存在*')
  expect(r.text).toContain('**💡 小贴士**')
  expect(r.text).not.toContain('> ')
  expect(r.text).toContain('**重点**')
  expect(r.text).toContain('🖼 a.png')
  expect(r.text).not.toContain('注释')
  expect(r.hrefs.length).toBe(2)
})

test('代码块里不转换', () => {
  const r = obsidianToMarkdown('```\n[[甲]]\n```', g)
  expect(r.text).toContain('[[甲]]')
})
