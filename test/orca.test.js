import { afterEach, describe, expect, test } from 'bun:test'
import { io, selectAccount } from '../src/adapters/orca/orca-cli.js'
import { checkShape } from '../src/adapters/orca/orca-limits.js'

const saved = { ...io }
afterEach(() => Object.assign(io, saved))

describe('Orca 응답 모양', () => {
  const payload = () => ({
    claude: { accounts: [] },
    codex: { accounts: [] },
    rateLimits: { inactiveClaudeAccounts: [], inactiveCodexAccounts: [] },
  })

  test('읽는 칸이 다 있으면 그대로 돌려준다', () => {
    const value = payload()
    expect(checkShape(value)).toBe(value)
  })

  test('칸이 빠졌으면 무엇이 없는지 적어 실패한다', () => {
    const value = payload()
    delete value.rateLimits.inactiveCodexAccounts
    delete value.claude.accounts
    expect(() => checkShape(value)).toThrow('claude.accounts, rateLimits.inactiveCodexAccounts 없음')
  })
})

describe('Orca CLI 로 계정 전환', () => {
  test('provider 와 계정 id 를 넘기고 JSON 으로 받는다', async () => {
    const calls = []
    io.bin = () => 'orca'
    io.run = async (bin, args) => {
      calls.push([bin, ...args])
      return { stdout: JSON.stringify({ ok: true, result: {} }) }
    }
    await selectAccount('codex', 'acct-1')
    expect(calls).toEqual([['orca', 'account', 'select', '--agent', 'codex', '--account', 'acct-1', '--json']])
  })

  test('거절되면 Orca 가 준 이유로 실패한다', async () => {
    io.run = async () => {
      throw Object.assign(new Error('exit 1'), {
        stdout: JSON.stringify({ ok: false, error: { code: 'invalid_argument', message: 'No managed Claude account' } }),
      })
    }
    await expect(selectAccount('claude', 'x')).rejects.toThrow('No managed Claude account')
  })
})
