import { expect, test } from 'claude-code/testing'

// /用量 runs the usage script and shows its table; the number after it is the day count.
test('/用量 shows the script output and passes the day count', async ($, on) => {
  const seen: string[][] = []
  on('process.run', async (_$, e) => {
    seen.push([...e.argv])
    return { value: { exitCode: 0, stdout: '近 7 天用量\n合计费用：$1.00\n', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } } as never
  })
  on('env.get', async () => ({ value: '/home/test' }) as never)

  const shown = await $.command.run({ command: '用量' } as never)
  expect(JSON.stringify(shown)).toContain('合计费用')
  expect(seen[0]?.at(-1)).toBe('7')
  expect(seen[0]?.some(a => a.endsWith('/.claude/scripts/ccusage-zh'))).toBe(true)

  await $.command.run({ command: '用量', args: '30' } as never)
  expect(seen[1]?.at(-1)).toBe('30')

  // Out-of-range counts are clamped rather than passed through.
  await $.command.run({ command: '用量', args: '9999' } as never)
  expect(seen[2]?.at(-1)).toBe('90')
})

test('/用量 reports a failed script instead of showing nothing', async ($, on) => {
  on('process.run', async () => ({ value: { exitCode: 1, stdout: '', stderr: 'boom', isStdoutTruncated: false, isStderrTruncated: false } }) as never)
  on('env.get', async () => ({ value: '/home/test' }) as never)

  const shown = await $.command.run({ command: '用量' } as never)
  expect(JSON.stringify(shown)).toContain('用量查询失败')
})
