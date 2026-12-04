import type { On } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

const MIN = 60 * 1000
const HOUR = 60 * MIN
const BAND = { component: 'AbovePrompt', props: { hasSurvey: false, isWorking: false, maxRows: 10, bodyColumns: 100 } as never } as const
const T0 = Date.parse('2026-12-02T02:00:00Z')

const usageAt = (context: { tokens: number; window: number; percent: number }) =>
  ({ value: { startedAt: T0, context, rateLimits: [] } }) as never

const find = async ($: Engine, pattern: RegExp) => {
  const ui = await $.ui.mount({ plugin: 'status-band', surface: 'terminal', ...BAND })
  const hit = await ui.find({ type: 'Text', text: pattern })
  await ui.unmount()
  return hit
}

// One turn of the main loop that read the cache: its model request, then its end.
const usage = {
  model: 'claude-opus-5-5',
  input_tokens: 2,
  output_tokens: 300,
  cache_read_input_tokens: 99_000,
  cache_creation_input_tokens: 800,
  ephemeral_1h_input_tokens: 800,
  ephemeral_5m_input_tokens: 0,
}
const turn = async ($: Engine, on: On) => {
  on('turn.step', async function* () {
    return { turnId: 't', index: 0, answer: '', toolUses: [], stopReason: 'end_turn', usage } as never
  })
  on('turn.complete', () => ({ text: '' }) as never)
  const stream = ($.turn.step as (e: unknown) => AsyncIterable<unknown>)({ turnId: 't', index: 0, model: usage.model, messageCount: 1 })
  for await (const _ of stream) void _
  await ($.turn.complete as (e: unknown) => Promise<unknown>)({ reason: 'answer', answer: 'ok', usage })
}

test('context shows used and capacity, green while under 70%', async ($, on) => {
  mock.clock(on, { now: T0 })
  on('session.usage', async () => usageAt({ tokens: 84_000, window: 200_000, percent: 42 }))
  const calm = await find($, /^ 84K\/200K$/)
  expect(calm).toBeDefined()
  expect(calm?.props.color).toBe('#3ecf8e')
})

test('context turns orange at 70% and red at 85%', async ($, on) => {
  mock.clock(on, { now: T0 })
  on('session.usage', async () => usageAt({ tokens: 150_000, window: 200_000, percent: 75 }))
  expect((await find($, /^ 150K\/200K$/))?.props.color).toBe('#ffb040')
})

test('context at 90% is red', async ($, on) => {
  mock.clock(on, { now: T0 })
  on('session.usage', async () => usageAt({ tokens: 180_000, window: 200_000, percent: 90 }))
  expect((await find($, /^ 180K\/200K$/))?.props.color).toBe('#ee5253')
})

test('a million-token window reads as 1M', async ($, on) => {
  mock.clock(on, { now: T0 })
  on('session.usage', async () => usageAt({ tokens: 120_000, window: 1_000_000, percent: 12 }))
  expect(await find($, /^ 120K\/1M$/)).toBeDefined()
})

test('a finished turn shows cache hit and tool count, and the cache countdown changes colour', async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  on('session.usage', async () => usageAt({ tokens: 84_000, window: 200_000, percent: 42 }))
  await turn($, on)

  // 99% of what the turn read came from the cache: green. A full hour left: green too.
  expect((await find($, /^99%$/))?.props.color).toBe('#3ecf8e')
  const full = await find($, /^剩60分$/)
  expect(full).toBeDefined()
  expect(full?.props.color).toBe('#3ecf8e')
  expect(await find($, /\d+工具$/)).toBeDefined()

  // 8 minutes left: orange.
  await clock.advance(52 * MIN)
  expect((await find($, /^剩8分$/))?.props.color).toBe('#ffb040')

  // For an hour-long cache: orange under 10 minutes, red under 3 minutes.
  await clock.advance(6 * MIN)
  expect((await find($, /^剩2分$/))?.props.color).toBe('#ee5253')

  // Under two minutes it counts seconds.
  await clock.advance(MIN + 15 * 1000)
  expect((await find($, /^剩45秒$/))?.props.color).toBe('#ee5253')

  // Past the lifetime: expired.
  await clock.advance(HOUR)
  expect((await find($, /^已过期$/))?.props.color).toBe('#ee5253')
})

// 桌面版：整条画成一张 Svg，圆角底块，宽度按像素算，并且不超出可用宽度
test('desktop draws one rounded Svg row that fits the width', async ($, on) => {
  mock.clock(on, { now: T0 })
  on('session.usage', async () => usageAt({ tokens: 120_000, window: 1_000_000, percent: 12 }))
  const ui = await $.ui.mount({ plugin: 'status-band', surface: 'desktop', ...BAND })
  const svg = await ui.find({ type: 'Svg' })
  await ui.unmount()
  expect(svg).toBeDefined()
  const props = svg?.props as { source: string; alt: string }
  expect(props.alt).toContain('120K/1M')
  expect(props.source).toContain('rx="7"')
  expect((svg?.props as { width: number }).width).toBeLessThanOrEqual((100 + 5) * 8.38 - 30)
})

test('desktop keeps the time tile after a finished turn when there is room', async ($, on) => {
  mock.clock(on, { now: T0 })
  on('session.usage', async () => usageAt({ tokens: 120_000, window: 1_000_000, percent: 12 }))
  await turn($, on)
  const ui = await $.ui.mount({ plugin: 'status-band', surface: 'desktop', ...BAND })
  const svg = await ui.find({ type: 'Svg' })
  await ui.unmount()
  const alt = (svg?.props as { alt: string }).alt
  expect(alt).toContain('工具')
  expect(alt).toContain('缓存')
})
