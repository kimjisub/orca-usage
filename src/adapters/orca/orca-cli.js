import { execFile } from 'node:child_process'
import fs from 'node:fs'
import { promisify } from 'node:util'

// launchd 로 뜬 백엔드의 PATH 에는 Orca 의 bin 이 없다. 앱 안의 경로를 먼저 본다.
const APP_CLI = '/Applications/Orca.app/Contents/Resources/bin/orca'
const TIMEOUT_MS = 20_000

/** 바꿔 끼울 수 있는 바깥. 테스트가 명령 실행을 가짜로 바꾼다. */
export const io = {
  run: promisify(execFile),
  bin: () => (fs.existsSync(APP_CLI) ? APP_CLI : 'orca'),
}

/**
 * Orca 의 공식 CLI 를 부르고 JSON 결과를 돌려준다.
 *
 * 비공개 RPC 와 달리 Orca 가 문서로 내놓은 명령이라 Orca 가 올라가도 이름과
 * 인자가 유지된다. 한 번에 1.5초쯤 걸려 자주 도는 조회에는 쓰지 않는다.
 */
async function run(args) {
  let stdout
  try {
    ({ stdout } = await io.run(io.bin(), [...args, '--json'], { timeout: TIMEOUT_MS, maxBuffer: 8 << 20 }))
  } catch (error) {
    // 실패해도 --json 이면 stdout 에 이유가 실려 온다.
    stdout = error.stdout
    if (!stdout) throw new Error(`orca ${args.slice(0, 2).join(' ')} 실패: ${error.message}`)
  }
  let parsed
  try {
    parsed = JSON.parse(stdout)
  } catch {
    throw new Error(`orca ${args.slice(0, 2).join(' ')}: JSON 이 아닌 응답`)
  }
  if (!parsed.ok) throw new Error(parsed.error?.message ?? `orca ${args.slice(0, 2).join(' ')} 실패`)
  return parsed.result
}

/**
 * 새로 띄우는 에이전트가 쓸 계정을 고른다. 이미 떠 있는 터미널은 옛 계정으로
 * 계속 돌고, 바뀐 계정은 그다음에 여는 세션부터 적용된다.
 *
 * @param {'claude'|'codex'} provider
 */
export async function selectAccount(provider, accountId) {
  await run(['account', 'select', '--agent', provider, '--account', accountId])
}
