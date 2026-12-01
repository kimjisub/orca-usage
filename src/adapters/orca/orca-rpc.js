import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { HOME } from '../../paths.js'
import { codexActiveId } from './system-codex.js'

const METADATA_PATH = path.join(HOME, 'Library/Application Support/orca/orca-runtime.json')
const TIMEOUT_MS = 10_000

/**
 * Orca 런타임에 직접 RPC 를 건다.
 *
 * `orca` CLI 가 안에서 쓰는 경로다. 공식 CLI(orca-cli.js)는 한 번에 1.5초쯤 걸리고
 * 사용량 재조회(refreshUsage)와 Codex 리셋 크레딧을 내놓지 않아, 2분마다 도는
 * 조회와 5초마다 도는 활성 계정 추적, 리셋 크레딧만 이 길로 간다.
 *
 * 봉투는 줄 단위 JSON 하나다: {id, authToken, method, params}\n
 */
function readMetadata() {
  const metadata = JSON.parse(fs.readFileSync(METADATA_PATH, 'utf8'))
  const unix = metadata.transports?.find((entry) => entry.kind === 'unix')
  if (!unix?.endpoint || !metadata.authToken) {
    throw new Error('Orca 런타임 정보가 불완전합니다. Orca 앱이 떠 있는지 확인하세요.')
  }
  return { endpoint: unix.endpoint, authToken: metadata.authToken }
}

export function call(method, params = {}, { timeoutMs = TIMEOUT_MS } = {}) {
  return new Promise((resolve, reject) => {
    let metadata
    try {
      metadata = readMetadata()
    } catch (error) {
      reject(error)
      return
    }

    const socket = net.createConnection(metadata.endpoint)
    const timer = setTimeout(() => {
      socket.destroy()
      reject(new Error(`${method} 응답이 없습니다`))
    }, timeoutMs)

    let settled = false
    const done = (error, value) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      socket.end()
      if (error) reject(error)
      else resolve(value)
    }

    let buffer = ''
    socket.on('data', (chunk) => {
      buffer += chunk
      let cut
      while ((cut = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, cut)
        buffer = buffer.slice(cut + 1)
        if (!line.trim()) continue
        let message
        try {
          message = JSON.parse(line)
        } catch {
          continue
        }
        // 런타임은 keepalive 프레임도 흘려보낸다. 우리 요청의 답만 받는다.
        if (message.id !== 'orca-usage') continue
        if (message.error) done(new Error(message.error.message ?? String(message.error)))
        else done(null, message.result)
        return
      }
    })
    socket.on('error', (error) => done(error))
    // 답 없이 닫히는 경우가 있다. 런타임이 재시작돼 토큰이 안 맞거나 내려가는
    // 중이면 FIN 만 온다. 여기서 안 끝내면 타임아웃까지 10초를 기다리고, 폴링이
    // 이것을 먼저 기다리므로 직접 조회로 넘어가는 것도 그만큼 늦다.
    socket.on('close', () => done(new Error(`${method} 연결이 답 없이 닫혔습니다`)))
    socket.on('connect', () => {
      socket.write(`${JSON.stringify({
        id: 'orca-usage', authToken: metadata.authToken, method, params,
      })}\n`)
    })
  })
}

/**
 * 지금 Orca 가 붙어 있는 계정 id. provider 마다 따로다.
 *
 * Codex 는 계정을 안 고른 채로도 돈다. 그때 activeAccountId 는 null 이고
 * 시스템 기본 로그인이 쓰이므로, 그 로그인의 행 id 를 돌려준다(system-codex.js).
 *
 * @returns {Promise<{claude: string|null, codex: string|null}>}
 */
export async function activeAccountIds() {
  const result = await call('accounts.list', { refreshUsage: false })
  return {
    claude: result?.claude?.activeAccountId ?? null,
    codex: codexActiveId(result),
  }
}
