// Claude 리셋 상태를 다시 묻는 간격. 권은 자주 바뀌지 않고, 이 조회도 사용량 API
// 와 같은 호출 예산(계정당 5분에 5회)에서 나간다.
const RESET_STATUS_MS = 30 * 60_000
// 요금제를 서버에 다시 묻는 간격. 업그레이드는 드물고, 늦어도 이만큼 뒤에 화면에 뜬다.
const PLAN_MS = 6 * 3_600_000

const grantsLeft = (status) => (status?.grants?.list ?? []).reduce((sum, grant) => sum + grant.resetsLeft, 0)
const atWall = (row) => (row?.usage?.windows ?? []).some((window) => window.label === '5h' && window.pct >= 100)

/**
 * Claude 계정마다 서버에 따로 묻는 것: 리셋권과 세션 리셋 상태, 그리고 요금제.
 * 묻는 일과 간격은 여기서 정하고, 결과로 무엇을 기록할지는 돌려준 값을 보고
 * 엔진이 정한다.
 */
export class ClaudeInfo {
  /** @param {import('./ports.js').KeychainPort} keychain */
  constructor(keychain) {
    this.keychain = keychain
    // 계정마다 {status, error, at}.
    this.resets = new Map()
    // 계정마다 {plan, at}. 못 받았으면 목록의 값(프로필 파일)을 쓴다.
    this.plans = new Map()
  }

  /**
   * 리셋 상태를 읽는다. 30분에 한 번이고, 5h 가 한도에 닿은 계정은 조회마다 본다.
   * 세션 리셋은 한도에 닿아야 열린다(not_at_wall).
   *
   * @returns {Promise<{account: object, left: number}[]>} 리셋권이 늘어난 계정
   */
  async readResets(accounts, rows, now) {
    const read = this.keychain.resetStatus
    if (!read) return []
    const grown = []
    for (const account of accounts) {
      if (account.provider !== 'claude') continue
      const seen = this.resets.get(account.id)
      const row = rows.find((entry) => entry.id === account.id)
      if (seen && !atWall(row) && now - seen.at < RESET_STATUS_MS) continue
      let result
      try {
        result = await read(account.id)
      } catch (error) {
        result = { status: null, error: error.message }
      }
      // 못 읽었으면 들고 있던 상태를 둔다. 권이 사라진 것이 아니다.
      const status = result.status ?? seen?.status ?? null
      this.resets.set(account.id, { status, error: result.error ?? null, at: now })
      if (result.status && seen?.status && grantsLeft(result.status) > grantsLeft(seen.status)) {
        grown.push({ account, left: grantsLeft(result.status) })
      }
    }
    return grown
  }

  /**
   * 요금제를 서버에 묻는다. 계정마다 6시간에 한 번이다.
   *
   * @returns {Promise<{account: object, plan: object}[]>} 새로 받은 요금제
   */
  async readPlans(accounts, now) {
    const read = this.keychain.plan
    if (!read) return []
    const got = []
    for (const account of accounts) {
      if (account.provider !== 'claude') continue
      const seen = this.plans.get(account.id)
      if (seen && now - seen.at < PLAN_MS) continue
      let result
      try {
        result = await read(account.id)
      } catch (error) {
        result = { plan: null, error: error.message }
      }
      // 못 읽었으면 다음 조회에서 다시 묻는다. 들고 있던 요금제는 둔다.
      if (!result.plan) {
        if (seen) this.plans.set(account.id, { ...seen, at: now })
        continue
      }
      this.plans.set(account.id, { plan: result.plan, at: now })
      got.push({ account, plan: result.plan })
    }
    return got
  }

  planOf(accountId) {
    return this.plans.get(accountId)?.plan
  }

  /** 한 계정의 리셋 상태. 화면이 그린다. Codex 는 row.credits 가 맡는다. */
  resetsOf(row) {
    if (row.provider !== 'claude') return null
    const seen = this.resets.get(row.id)
    return seen ? { ...seen.status, error: seen.error, checkedAt: seen.at } : null
  }
}
