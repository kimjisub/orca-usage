import { isAbandoned } from '../core/policy.js'

// 갱신에 실패한 토큰은 이만큼 다시 건드리지 않는다. 폐기된 refresh token 으로
// 조회 주기마다 토큰 엔드포인트를 두드리면 아무것도 나아지지 않고 요청만 쌓인다.
export const REFRESH_RETRY_MS = 30 * 60_000

// refresh token 만료 경고 단계. 작은 것부터 보고 처음 맞는 단계를 쓴다.
const REFRESH_WARN_STAGES = [
  { label: '만료', ms: 0 },
  { label: '6시간', ms: 6 * 3_600_000 },
  { label: '1일', ms: 24 * 3_600_000 },
  { label: '3일', ms: 3 * 24 * 3_600_000 },
]

/**
 * 계정별 토큰에 대해 백엔드가 아는 것. 키체인을 읽거나 갱신하는 일은 엔진이 하고,
 * 여기는 그 결과를 쌓아 두었다가 상세 화면이 그릴 요약으로 낸다. 원문 토큰은
 * 들고 있지 않고 리프레시 토큰은 지문(core/fingerprint.js)만 둔다.
 */
export class TokenBook {
  constructor() {
    // 액세스 토큰의 만료 시각과 그것을 확인한 시각. 조회마다 다시 읽는다.
    this.expiry = new Map()
    this.expiryCheckedAt = new Map()
    // 액세스 토큰의 만료 시각이 늘어난 것을 본 시각. 누가 갱신했든 여기 남는다.
    this.accessRenewedAt = new Map()
    // 백엔드가 직접 갱신한 시각. 캐시에 남아 다시 띄워도 안다.
    this.ourRefreshAt = new Map()
    this.failedAt = new Map()
    // 리프레시 토큰의 지문과, 지문이 바뀐 것을 본 시각.
    this.refreshPrint = new Map()
    // 발급처가 리프레시 토큰을 폐기했다고 답한 시각. 새 토큰이 보이면 지운다.
    this.revokedAt = new Map()
    // 토큰을 어디서 읽었나. Claude 는 profile, Codex 는 codex-auth.
    this.source = new Map()
    // 리프레시 토큰의 만료. Claude 만 키체인에 있고 Codex 는 알 수 없다.
    this.refreshExpiry = new Map()
    // Codex 토큰은 Orca 와 Codex 가 돌린다. 만료와 마지막 갱신을 읽어 보여 주기만 한다.
    this.codex = new Map()
    // 만료 경고를 어디까지 보냈나. 계정마다 "기한:단계" 를 적어 같은 단계를 두 번 알리지 않는다.
    this.warned = new Map()
  }

  /** 캐시에 남은 만료와 백엔드의 마지막 갱신으로 첫 상태를 세운다. */
  seed(cache) {
    for (const [id, entry] of Object.entries(cache)) {
      if (typeof entry?.expiresAt === 'number') this.expiry.set(id, entry.expiresAt)
      if (entry?.refreshedAt) this.ourRefreshAt.set(id, entry.refreshedAt)
    }
  }

  /**
   * 읽은 토큰을 이전 값과 견준다. 만료가 늘었으면 액세스 토큰이 새로 나온 것이고,
   * 지문이 바뀌었으면 리프레시 토큰이 교체된 것이다. 처음 읽은 값은 비교할 것이
   * 없어 교체 시각을 모른다.
   */
  observe(accountId, { expiresAt, refresh, refreshExpiresAt = null, source = null }, now) {
    if (source) this.source.set(accountId, source)
    this.refreshExpiry.set(accountId, refreshExpiresAt)
    const previous = this.expiry.get(accountId)
    if (previous != null && expiresAt != null && expiresAt > previous) this.accessRenewedAt.set(accountId, now)
    this.expiry.set(accountId, expiresAt)
    this.expiryCheckedAt.set(accountId, now)
    const seen = this.refreshPrint.get(accountId)
    if (!seen) {
      this.refreshPrint.set(accountId, { print: refresh, rotatedAt: null })
    } else if (seen.print !== refresh) {
      this.refreshPrint.set(accountId, { print: refresh, rotatedAt: now })
      if (refresh) this.revokedAt.delete(accountId)
    }
  }

  /** 다시 읽지 못했을 때 들고 있던 지문과 리프레시 만료를 그대로 쓴 값. */
  lastKnown(accountId, expiresAt) {
    return {
      expiresAt,
      refresh: this.refreshPrint.get(accountId)?.print ?? null,
      refreshExpiresAt: this.refreshExpiry.get(accountId) ?? null,
    }
  }

  /**
   * 직접 조회 경로가 토큰을 갱신했으면 적는다. 새로 갱신한 것이면 true 다.
   */
  takeRowRefresh(row) {
    if (!row.refreshedAt || row.refreshedAt <= (this.ourRefreshAt.get(row.id) ?? 0)) return false
    this.ourRefreshAt.set(row.id, row.refreshedAt)
    if (typeof row.expiresAt === 'number') this.expiry.set(row.id, row.expiresAt)
    this.accessRenewedAt.set(row.id, row.refreshedAt)
    return true
  }

  refreshed(accountId, now) {
    this.failedAt.delete(accountId)
    this.ourRefreshAt.set(accountId, now)
  }

  failed(accountId, now, { revoked = false } = {}) {
    this.failedAt.set(accountId, now)
    if (revoked) this.revokedAt.set(accountId, now)
  }

  markRevoked(accountId, now) {
    this.revokedAt.set(accountId, now)
  }

  /** 지난 실패 뒤로 다시 갱신해 볼 때가 됐는가. */
  mayRetry(accountId, now) {
    return now - (this.failedAt.get(accountId) ?? 0) >= REFRESH_RETRY_MS
  }

  /** Codex 계정들의 토큰 정보를 통째로 바꾼다. */
  setCodex(infos, now) {
    this.codex = infos
    for (const [accountId, info] of infos) this.observe(accountId, info, now)
  }

  /**
   * refresh token 만료 경고 단계. 이미 알린 단계면 null 이다. 재로그인으로 기한이
   * 바뀌면 처음부터 다시 센다.
   */
  warnStage(accountId, deadline, now) {
    if (!deadline) return null
    const left = deadline - now
    const stage = REFRESH_WARN_STAGES.find((entry) => left <= entry.ms)
    if (!stage) return null
    const key = `${deadline}:${stage.label}`
    if (this.warned.get(accountId) === key) return null
    this.warned.set(accountId, key)
    return left <= 0 ? '만료됨' : `${stage.label} 이내 만료`
  }

  /**
   * 한 계정의 토큰 요약. 상세 화면이 그린다.
   *
   * owner 는 지금 누가 갱신할 차례인가다. 살아 있으면 Orca(orca), 만료된 지 한
   * 시간이 넘었으면 다음 조회의 백엔드(backend), 백엔드가 갱신에 실패해 기다리는
   * 중이면 retry 다. Codex 는 늘 Orca 와 Codex 의 몫이다.
   */
  view(row, { now, lastPollAt }) {
    const seen = this.refreshPrint.get(row.id)
    const refresh = {
      // 읽은 적이 없으면 null, 읽었는데 비어 있으면 false 다.
      present: seen ? Boolean(seen.print) : null,
      rotatedAt: seen?.rotatedAt ?? null,
      revokedAt: this.revokedAt.get(row.id) ?? null,
      expiresAt: this.refreshExpiry.get(row.id) ?? null,
    }
    if (row.provider === 'codex') {
      const info = this.codex.get(row.id)
      if (!info) return null
      return {
        expiresAt: info.expiresAt,
        renewedAt: info.refreshedAt,
        loginAt: info.loginAt ?? null,
        checkedAt: lastPollAt,
        owner: 'orca',
        source: 'codex-auth',
        refresh,
      }
    }
    const expiresAt = this.expiry.get(row.id) ?? null
    const failedAt = this.failedAt.get(row.id) ?? null
    const waiting = failedAt != null && now - failedAt < REFRESH_RETRY_MS
    // 우리가 한 갱신과 만료가 늘어난 것을 본 시각 중 나중 것을 갱신 시각으로 쓴다.
    const observed = this.accessRenewedAt.get(row.id) ?? null
    const ours = this.ourRefreshAt.get(row.id) ?? null
    return {
      expiresAt,
      renewedAt: Math.max(observed ?? 0, ours ?? 0) || null,
      renewedBy: ours != null && ours >= (observed ?? 0) ? 'backend' : observed != null ? 'other' : null,
      checkedAt: this.expiryCheckedAt.get(row.id) ?? null,
      refreshedAt: ours,
      owner: waiting ? 'retry' : isAbandoned(expiresAt, now) ? 'backend' : 'orca',
      retryAt: waiting ? failedAt + REFRESH_RETRY_MS : null,
      source: this.source.get(row.id) ?? 'profile',
      refresh,
    }
  }
}
