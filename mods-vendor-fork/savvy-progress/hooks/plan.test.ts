import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

const PLAN = 'mcp__ccd_turn__update_plan'
const BAND = { component: 'AbovePrompt', props: { hasSurvey: false, isWorking: false, maxRows: 10, bodyColumns: 100 } as never } as const

// How many Text rows on the bar match each pattern.
async function bar($: Engine, patterns: RegExp[]) {
  const ui = await $.ui.mount({ plugin: 'savvy-progress', surface: 'terminal', ...BAND })
  const counts: number[] = []
  for (const p of patterns) counts.push((await ui.findAll({ type: 'Text', text: p })).length)
  await ui.unmount()
  return counts
}

test('the bar follows the main session task list, without any subagent', async ($, on) => {
  // The real tool lives in the host; here the engine only needs it to answer.
  on('tool.call', { tool: PLAN } as never, async () => ({ result: 'ok' }) as never)

  // Nothing reported yet: no bar.
  expect(await bar($, [/^任务 /])).toEqual([0])

  await $.tool.call({
    tool: PLAN,
    items: [
      { content: '第一步', status: 'completed' },
      { content: '第二步', status: 'in_progress' },
      { content: '第三步', status: 'pending' },
    ],
  } as never)
  expect(await bar($, [/^第二步$/, /^任务 1\/3$/])).toEqual([1, 1])

  await $.tool.call({ tool: PLAN, advance: true } as never)
  expect(await bar($, [/^第三步$/, /^任务 2\/3$/])).toEqual([1, 1])

  await $.tool.call({ tool: PLAN, advance: true } as never)
  expect(await bar($, [/^完成$/])).toEqual([1])
})

test('a dismissed bar comes back with /agents-info bar', async ($, on) => {
  on('tool.call', { tool: PLAN } as never, async () => ({ result: 'ok' }) as never)
  await $.tool.call({ tool: PLAN, items: [{ content: '做事', status: 'in_progress' }] } as never)
  expect(await bar($, [/^做事$/])).toEqual([1])

  const ui = await $.ui.mount({ plugin: 'savvy-progress', surface: 'terminal', ...BAND })
  await ui.press({ key: 'savvy-dismiss' })
  await ui.unmount()
  expect(await bar($, [/^做事$/])).toEqual([0])

  const shown = await $.command.run({ command: 'agents-info', args: 'bar' } as never)
  expect(JSON.stringify(shown)).toContain('进度条已显示')
  expect(await bar($, [/^做事$/])).toEqual([1])

  const hidden = await $.command.run({ command: 'agents-info', args: 'bar' } as never)
  expect(JSON.stringify(hidden)).toContain('进度条已隐藏')
  expect(await bar($, [/^做事$/])).toEqual([0])
})

test('wrap_up completes the remaining steps', async ($, on) => {
  on('tool.call', { tool: PLAN } as never, async () => ({ result: 'ok' }) as never)
  on('tool.call', { tool: 'mcp__ccd_turn__wrap_up' } as never, async () => ({ result: 'ok' }) as never)
  await $.tool.call({ tool: PLAN, items: [{ content: '甲', status: 'completed' }, { content: '乙', status: 'in_progress' }] } as never)
  await $.tool.call({ tool: 'mcp__ccd_turn__wrap_up', recap: 'x' } as never)
  expect(await bar($, [/^完成$/])).toEqual([1])
})

test('the step in progress is drawn as a lighter segment after the finished part', async ($, on) => {
  on('tool.call', { tool: PLAN } as never, async () => ({ result: 'ok' }) as never)
  await $.tool.call({
    tool: PLAN,
    items: [
      { content: '甲', status: 'completed' },
      { content: '乙', status: 'in_progress' },
      { content: '丙', status: 'pending' },
    ],
  } as never)
  const ui = await $.ui.mount({ plugin: 'savvy-progress', surface: 'desktop', ...BAND })
  const source = (await ui.findAll({ type: 'Svg' })).map(el => String(el.props.source)).join('')
  await ui.unmount()
  expect(source).toContain('class="rn"')

  // Everything finished: no lighter segment left.
  await $.tool.call({ tool: PLAN, advance: true } as never)
  await $.tool.call({ tool: PLAN, advance: true } as never)
  const done = await $.ui.mount({ plugin: 'savvy-progress', surface: 'desktop', ...BAND })
  const finished = (await done.findAll({ type: 'Svg' })).map(el => String(el.props.source)).join('')
  await done.unmount()
  expect(finished).not.toContain('class="rn"')
})

const turnEnd = ($: Engine) => ($.turn.complete as (e: unknown) => Promise<unknown>)({ reason: 'answer', answer: 'ok' })

test('without a task list, a turn that uses tools still draws a bar and finishes with the turn', async ($, on) => {
  on('tool.call', { tool: 'Bash' } as never, async () => ({ result: 'ok' }) as never)
  on('turn.complete', () => ({ text: '' }) as never)

  expect(await bar($, [/^处理中$/])).toEqual([0])
  await $.tool.call({ tool: 'Bash', command: 'ls' } as never)
  expect(await bar($, [/^处理中$/, /^任务 0\/1$/])).toEqual([1, 1])

  await turnEnd($)
  expect(await bar($, [/^完成$/])).toEqual([1])
})

test('a bar closed with the cross comes back for the next task', async ($, on) => {
  on('tool.call', { tool: 'Bash' } as never, async () => ({ result: 'ok' }) as never)
  on('turn.complete', () => ({ text: '' }) as never)

  await $.tool.call({ tool: 'Bash', command: 'ls' } as never)
  const ui = await $.ui.mount({ plugin: 'savvy-progress', surface: 'terminal', ...BAND })
  await ui.press({ key: 'savvy-dismiss' })
  await ui.unmount()
  expect(await bar($, [/^处理中$/])).toEqual([0])

  await turnEnd($)
  await $.tool.call({ tool: 'Bash', command: 'pwd' } as never)
  expect(await bar($, [/^处理中$/])).toEqual([1])
})

test('a task list takes over from the automatic bar', async ($, on) => {
  on('tool.call', { tool: 'Bash' } as never, async () => ({ result: 'ok' }) as never)
  on('tool.call', { tool: PLAN } as never, async () => ({ result: 'ok' }) as never)
  await $.tool.call({ tool: 'Bash', command: 'ls' } as never)
  await $.tool.call({ tool: PLAN, items: [{ content: '真正的第一步', status: 'in_progress' }, { content: '第二步', status: 'pending' }] } as never)
  expect(await bar($, [/^真正的第一步$/, /^任务 0\/2$/])).toEqual([1, 1])
})
