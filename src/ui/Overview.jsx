import React from 'react'
import { Box } from 'ink'
import { Score, scoreHeight } from './Score.jsx'
import { Schedule } from './Schedule.jsx'

// 일정이 일주일을 다 그리는 데 드는 줄. 제목, 시간축, 요일 일곱, 범례.
const WEEK_ROWS = 10

/**
 * 합계 줄을 고른 상세 화면. 어느 계정을 쓸지(판정)와 앞으로 언제 막히는지(일정)를
 * 한 화면에 둔다. 판정이 먼저 자리를 잡고 남는 줄을 일정이 쓴다. 모자라면 판정을
 * 줄여 일정의 일주일 격자를 지킨다.
 */
export function Overview({ scored, activeId, useId, decision, rows, historyById, now, height, columns }) {
  const scoreRows = Math.max(3, Math.min(scoreHeight(scored), height - WEEK_ROWS - 1))
  return (
    <Box flexDirection="column">
      <Score
        scored={scored}
        activeId={activeId}
        useId={useId}
        decision={decision}
        height={scoreRows}
        columns={columns}
      />
      <Box height={1} />
      <Schedule rows={rows} historyById={historyById} now={now} height={Math.max(3, height - scoreRows - 1)} columns={columns} />
    </Box>
  )
}
