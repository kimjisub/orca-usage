import React from 'react'
import { Box, Text } from 'ink'
import { shortSpan } from '../core/format.js'
import { needsRelogin } from '../core/policy.js'
import { versionLabel } from '../adapters/install/install.js'

/**
 * 화면의 테두리: 머리글, 탭 줄, 대상 줄, 맨 아래 단축키 줄. 무엇을 그릴지는
 * App.jsx 가 정하고 여기는 받은 대로 그린다.
 */

// 섹션 머리글. 계정 수와 창 구조가 provider 마다 달라 목록을 갈라 세운다.
export const PROVIDER_LABEL = { claude: 'Claude', codex: 'Codex' }
// 그래프가 그리는 값. g 가 이 둘을 오간다.
const GRAPH_KIND_LABEL = { level: '사용량', rate: '소비' }

// 라벨을 짧게 둔다. 한 줄에 다 실려야 해서 길면 통째로 밀린다. 패널 이동은
// 좌우 화살표와 탭 클릭이라 키가 없다.
const ACTIONS = [
  { key: 'r', label: '전체 재조회' },
  { key: 't', label: '토큰 갱신' },
  { key: 'a', label: '자동 전환' },
  { key: 'o', label: '창 미리 열기' },
  { key: 'c', label: '리셋' },
  { key: 'g', label: '그래프' },
  { key: 'w', label: '기간' },
  { key: 'x', label: '숨김' },
  { key: 'enter', label: '계정 전환' },
  { key: '?', label: '도움말' },
  { key: 'q', label: '종료' },
]
// 이 화면의 버전. 백엔드와 다르면 업데이트 뒤 한쪽만 새 코드로 도는 중이다.
export const SCREEN_VERSION = versionLabel()

/**
 * 머리글. 왼쪽은 지금 일어난 일, 오른쪽은 백엔드의 상태다. 백엔드에 붙어
 * 있지 않으면 그 사실이 가장 먼저다. 붙어 있지 않은 동안의 숫자는 낡았다.
 */
export function Header({ status, snapshot, hello, now, message }) {
  const poll = snapshot?.poll
  let right
  if (status === 'lost') {
    right = <Text color="yellow" bold>{'백엔드 연결 끊김, 재연결 중'}</Text>
  } else if (!snapshot) {
    right = <Text color="gray">{'백엔드 연결 중'}</Text>
  } else {
    const countdown = poll?.running ? '조회 중' : poll?.nextAt ? `다음 조회 ${shortSpan(poll.nextAt - now)}` : ''
    const relogin = (snapshot.accounts ?? []).filter((row) => needsRelogin(row.token, now)).length
    right = (
      <>
        {/* 놓치면 계정 하나가 통째로 멈춘다. 머리글에서 가장 먼저 보이게 둔다. */}
        {relogin ? <Text color="red" bold>{`재로그인 필요 ${relogin}  `}</Text> : null}
        {/* Orca 없이 직접 치는 중이면 알린다. 값이 낡거나 백오프에 걸릴 수 있어서다. */}
        {snapshot.orca?.connected ? null : <Text color="yellow">{'Orca 연결 없음, 직접 조회  '}</Text>}
        {hello && hello.version !== SCREEN_VERSION
          ? <Text color="yellow">{`백엔드 버전 ${hello.version}  `}</Text>
          : null}
        {snapshot.update?.available ? <Text color="cyan" bold>{'업데이트 있음 (u)  '}</Text> : null}
        {/* 터미널에서 직접 띄운 백엔드다. 그 터미널을 닫으면 사라진다. */}
        {hello && hello.source !== 'launchd' ? <Text color="gray">{'수동 실행 백엔드  '}</Text> : null}
        <Text color="gray">{countdown}</Text>
      </>
    )
  }
  return (
    <>
      {/* 좁은 화면에서 두 덩이가 맞물려 접히면 머리글이 두 줄을 먹는다. */}
      <Box justifyContent="space-between" paddingX={1} flexShrink={0}>
        <Text wrap="truncate">
          {/* 이 화면의 버전. 백엔드와 다르면 오른쪽에 따로 알린다. */}
          <Text color="white" bold>{'orca-usage '}</Text>
          <Text color="gray">{SCREEN_VERSION}</Text>
          {message ? <Text color="yellow">{`   ${message}`}</Text> : null}
        </Text>
        <Text wrap="truncate">{right}</Text>
      </Box>
      <Text> </Text>
    </>
  )
}

// 켜고 끄는 키. 단축키 줄이 지금 상태를 함께 보인다.
const TOGGLE_KEYS = { a: 'autoSwitch', o: 'keepAlive' }

/**
 * 단축키 줄의 항목. 켜고 끄는 것은 상태를 붙이고, 업데이트가 있으면 u 가 종료
 * 앞에 들어간다. g 는 지금 그리는 값을 적는다.
 */
export const actionsFor = (updateAvailable, policy, graphKind) => {
  const base = updateAvailable
    ? [...ACTIONS.slice(0, -1), { key: 'u', label: '업데이트' }, ACTIONS.at(-1)]
    : ACTIONS
  return base.map((action) => {
    if (action.key === 'g') return { ...action, label: `그래프 ${GRAPH_KIND_LABEL[graphKind]}` }
    const field = TOGGLE_KEYS[action.key]
    if (!field || !policy) return action
    const on = Boolean(policy[field])
    return { ...action, label: `${action.label} ${on ? '켬' : '끔'}`, on }
  })
}

/** 단축키 줄. 폭이 모자라면 항목을 통째로 다음 줄로 넘긴다(bars.js). */
export function ActionBar({ lines }) {
  return (
    <Box flexDirection="column" flexShrink={0}>
      {lines.map((line, index) => (
        <Text key={index} wrap="truncate">
          {'  '}
          {line.map((action) => (
            <Text key={action.key}>
              <Text color="cyan">{`[${action.key}]`}</Text>
              <Text color={action.on ? 'green' : 'gray'} bold={Boolean(action.on)}>{` ${action.label}`}</Text>
              <Text>{'  '}</Text>
            </Text>
          ))}
        </Text>
      ))}
    </Box>
  )
}

// 탭 줄의 클릭 좌표를 재는 자리. 계정 번호와 안 겹치는 값이면 된다.
export const TAB_HIT = -2

/**
 * 탭 줄. 무엇을 볼 수 있고 지금 어디인지 한 줄로 보인다. 눌러도 바뀐다.
 * 폭이 모자라면 고른 탭 주변만 두고 가려진 쪽에 `<` `>` 를 붙인다(bars.js).
 */
export function Tabs({ view, mode }) {
  return (
    <Text wrap="truncate">
      <Text color="gray">{view.lead}</Text>
      {view.items.map((tab) => (
        <Text key={tab.mode} color={tab.mode === mode ? 'cyan' : 'gray'} bold={tab.mode === mode}>
          {tab.mode === mode ? ` [${tab.label}]` : `  ${tab.label} `}
        </Text>
      ))}
      <Text color="gray">{view.tail}</Text>
    </Text>
  )
}

/** 좁은 화면에서 그래프와 상세가 누구를 그리는지. 목록이 안 보여서 따로 적는다. */
export function TargetLine({ row, provider }) {
  return (
    <Text wrap="truncate">
      <Text color="gray">{'대상  '}</Text>
      {row
        ? <Text color="white">{`${row.index} ${row.email}`}</Text>
        : <Text color="white">{`${PROVIDER_LABEL[provider] ?? provider} 전체`}</Text>}
    </Text>
  )
}

