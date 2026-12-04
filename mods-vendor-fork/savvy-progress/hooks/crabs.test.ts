import { expect, mock, test } from 'claude-code/testing'
import { BODY_COLORS, CLAY, COSTUMES, GENERIC, LOOK_COSTUMES, crab, looksOf, splitLabel } from './crabs.js'

const PLUGIN = 'savvy-progress'
const pane = { title: '', isFocused: false, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} } as const
const wf = (key: string, label: string, type = 'workflow-subagent') => ({ key, type, label, tier: 'other' })

test('looks: a label splits into role and item', () => {
  expect(splitLabel('读者视角 2612-到店-了解-01')).toEqual({ role: '读者视角', item: '2612-到店-了解-01' })
  expect(splitLabel('review:src/a.ts')).toEqual({ role: 'review', item: 'src/a.ts' })
  expect(splitLabel('检索小红书资料')).toEqual({ role: '检索小红书资料', item: '检索小红书资料' })
})

test('looks: the costume follows the role, the body color follows the item', () => {
  const looks = looksOf([
    wf('a', '起草 2612-复购-了解-01'),
    wf('b', '读者视角 2612-复购-了解-01'),
    wf('c', '规则合规 2612-复购-了解-01'),
    wf('d', '豆包出图 2612-复购-了解-01'),
    wf('e', '起草 2612-到店-了解-01'),
    wf('f', '读者视角 2612-到店-了解-01'),
  ])
  expect(looks.get('a')).toEqual({ costume: 'writer', body: BODY_COLORS[0] })
  expect(looks.get('b')).toEqual({ costume: 'reader', body: BODY_COLORS[0] })
  expect(looks.get('c')).toEqual({ costume: 'judge', body: BODY_COLORS[0] })
  expect(looks.get('d')).toEqual({ costume: 'painter', body: BODY_COLORS[0] })
  expect(looks.get('e')).toEqual({ costume: 'writer', body: BODY_COLORS[1] })
  expect(looks.get('f')).toEqual({ costume: 'reader', body: BODY_COLORS[1] })
})

test('looks: roles without a keyword get distinct costumes, kept as the list grows', () => {
  const first = looksOf([wf('a', '甲方 x'), wf('b', '乙方 x')])
  const later = looksOf([wf('a', '甲方 x'), wf('b', '乙方 x'), wf('c', '丙方 y'), wf('d', '甲方 y')])
  expect(first.get('a')?.costume).toBe(GENERIC[0])
  expect(first.get('b')?.costume).toBe(GENERIC[1])
  expect(later.get('a')).toEqual(first.get('a'))
  expect(later.get('b')).toEqual(first.get('b'))
  expect(later.get('c')?.costume).toBe(GENERIC[2])
  expect(later.get('d')).toEqual({ costume: GENERIC[0], body: later.get('c')?.body })
})

test('looks: savvy tiers and named agent types keep their own costumes', () => {
  const looks = looksOf([
    { key: 'h', type: 'savvy-heavy', label: '修复解析器', tier: 'heavy' },
    { key: 'x', type: 'Explore', label: '找模板', tier: 'other' },
    { key: 's', type: 'scout', label: '列清单', tier: 'other' },
    { key: 't', type: 'some-plugin:tool-runner', label: '转码', tier: 'other' },
    { key: 'p', type: 'Plan', label: '想想', tier: 'other' },
  ])
  expect(['h', 'x', 's', 't', 'p'].map(k => looks.get(k)?.costume)).toEqual(['heavy', 'explore', 'scout', 'robot', 'wizard'])
})

test('costumes: every costume a look can pick is drawn, inside the 30×28 grid', () => {
  for (const name of LOOK_COSTUMES) {
    expect(Object.hasOwn(COSTUMES, name)).toBe(true)
    const drawn = crab(0, 0, name, '#888780', CLAY, false, true, 1)
    expect(drawn).toContain(`c-${name} run`)
    for (const m of drawn.matchAll(/<rect x="(-?[\d.]+)" y="(-?[\d.]+)" width="([\d.]+)" height="([\d.]+)"/g)) {
      const [x, y, w, h] = m.slice(1).map(Number) as [number, number, number, number]
      expect(x >= 0 && y >= 0 && x + w <= 30 && y + h <= 28).toBe(true)
    }
  }
})

test('pane: agents of different roles and items draw different crabs', async ($, on) => {
  mock.clock(on)
  on('ui.open', () => ({ value: { isPlaced: true } }))
  let n = 0
  on('agent.spawn', () => ({ model: 'claude-opus-5-5', agentId: `a${++n}` }))
  on('turn.complete', () => ({ text: '' }) as never)
  for (const [i, description] of ['读者视角 2612-到店-了解-01', '规则合规 2612-到店-了解-01', '起草 2612-复购-了解-02'].entries()) {
    await $.agent.spawn({ tool_use_id: `t${i}`, prompt: 'p', description, subagentType: 'workflow-subagent', provider: 'engine', parentModel: 'claude-opus-5-5', background: false, fork: false } as never)
  }
  // 第一只跑完：它改成“闲着”的眨眼挥钳，带相位类；另外两只还在横行。
  await ($.turn.complete as (e: unknown) => Promise<unknown>)({ turnId: 'turn', agentId: 'a1', reason: 'answer', usage: null })
  const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', component: 'Pane', requestId: 'savvy-agents', props: pane })
  const drawn = (await ui.findAll({ type: 'Svg' })).map(el => String(el.props.source)).join('')
  expect(drawn).toMatch(/<g class="c-reader idle p\d{1,2}">/)
  // 画出来的螃蟹元素（不是样式表里的规则）：三种服装各一只，第二个条目换了身体色。
  for (const c of ['judge', 'writer']) expect(drawn).toContain(`<g class="c-${c} run">`)
  expect(drawn).toContain(`fill="${BODY_COLORS[1]}"`)
  expect(drawn).not.toContain('<g class="c-other')
})

test('costumes: a finished crab blinks and waves on a phase that keeps going across redraws', () => {
  const at0 = crab(0, 0, 'judge', '#888780', CLAY, false, false, 1, false, true, 3)
  const at1 = crab(0, 0, 'judge', '#888780', CLAY, false, false, 1, false, true, 16)
  expect(at0).toContain('<g class="c-judge idle p3">')
  expect(at1).toContain('<g class="c-judge idle p4">')
  // 跑动中的螃蟹不带相位类，周期都能整除 1 秒
  expect(crab(0, 0, 'judge', '#888780', CLAY, false, true, 1, false, false, 7)).toContain('<g class="c-judge run">')
})
