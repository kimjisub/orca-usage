import { useCallback, useState } from 'react'
import { confirmWordOf } from './ResetModal.jsx'

/**
 * 리셋 크레딧 확인 창의 상태와 키. 되돌릴 수 없으므로 키 한 번으로 쓰지 않는다.
 * c 는 창을 열 뿐이고 세 단계(요약, 이름 입력, 마지막 확인)를 지나야 쓴다
 * (ResetModal.jsx). Claude 는 서버가 Claude Code 의 요청만 받아 그쪽으로 안내한다.
 *
 * @param {{selectedRow: object|null, allRows: object[], notify: (text: string) => void,
 *   send: (method: string, params?: object, options?: object) => Promise<any>}} options
 */
export function useResetFlow({ selectedRow, allRows, notify, send }) {
  const [resetFlow, setResetFlow] = useState(null)
  const openReset = useCallback(() => {
    if (!selectedRow) return notify('계정을 먼저 고르세요')
    if (selectedRow.provider === 'claude') {
      return notify('Claude 리셋은 Claude Code 의 /usage-credits')
    }
    if (selectedRow.system) return notify('Orca 관리 밖 로그인은 Orca 앱에서 리셋')
    if (!(selectedRow.credits?.available > 0)) return notify('리셋 크레딧 없음')
    setResetFlow({ accountId: selectedRow.id, step: 1, choice: 0, typed: '' })
    return undefined
  }, [selectedRow, notify])

  // 확인 창이 가리키는 계정. 창이 떠 있는 동안에도 백엔드 상태를 따라간다.
  const resetRow = resetFlow ? allRows.find((row) => row.id === resetFlow.accountId) : null
  const closeReset = useCallback((text) => {
    setResetFlow(null)
    if (text) notify(text)
  }, [notify])

  /** 확인 창의 키. 창이 떠 있으면 다른 키는 전부 여기서 끝난다. */
  const onResetKey = useCallback((input, key) => {
    const flow = resetFlow
    if (key.escape) return closeReset('리셋 취소')
    // 단계마다 크레딧이 아직 있는지 다시 본다. 그사이 다른 곳에서 썼을 수 있다.
    if (!(resetRow?.credits?.available > 0)) return closeReset('쓸 리셋 크레딧이 없어 닫았습니다')
    if (flow.step === 2) {
      if (key.return) {
        if (flow.typed !== confirmWordOf(resetRow)) return notify('입력한 이름이 다릅니다')
        return setResetFlow({ ...flow, step: 3, choice: 0 })
      }
      if (key.backspace || key.delete) return setResetFlow({ ...flow, typed: flow.typed.slice(0, -1) })
      if (input && !key.ctrl && !key.meta && /^[\x20-\x7e]+$/.test(input)) {
        return setResetFlow({ ...flow, typed: (flow.typed + input).slice(0, 64) })
      }
      return undefined
    }
    if (key.leftArrow || key.rightArrow || input === 'h' || input === 'l' || key.tab) {
      return setResetFlow({ ...flow, choice: flow.choice ? 0 : 1 })
    }
    if (!key.return) return undefined
    if (flow.choice === 0) return closeReset('리셋 취소')
    if (flow.step === 1) return setResetFlow({ ...flow, step: 2, choice: 0, typed: '' })
    const row = resetRow
    closeReset(null)
    return send('useResetCredit', { accountId: row.id }, {
      pending: `리셋 크레딧 사용 중: ${row.email}`,
      timeoutMs: 120_000,
      done: (result) => `${row.email}: ${result?.text ?? '끝'}`,
    })
  }, [resetFlow, resetRow, closeReset, notify, send])

  return { resetFlow, resetRow, openReset, onResetKey }
}
