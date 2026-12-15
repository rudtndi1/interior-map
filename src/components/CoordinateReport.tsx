import { Icon } from './Icons'
import type { CoordinateRun } from '../types'

type Props = {
  result?: CoordinateRun | null
  blocked: boolean
  submitting: boolean
  onRetry: () => void
}

const count = (value: number) => value.toLocaleString('ko-KR')
const stamp = (value: string) => new Date(value).toLocaleString('ko-KR', {
  timeZone: 'Asia/Seoul', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
})

export function CoordinateReport({ result, blocked, submitting, onRetry }: Props) {
  const working = result?.phase === 'running'
  const phase = working ? '진행 중' : result?.phase === 'stopped' ? '중단' : '완료'
  const attempted = result ? result.success + result.unmatched + result.errors : 0
  const target = result ? result.total - result.reused : 0
  return <section className="settings-card geo-report" aria-labelledby="geo-report-title">
    <div className="geo-heading"><div>
      <div className="settings-eyebrow"><Icon name="pin" size={16}/>ADDRESS LOOKUP</div>
      <h2 id="geo-report-title">주소 변환 내역</h2>
      <p>공고를 다시 수집하지 않고, 저장된 주소 중 좌표가 없는 주소만 카카오에서 찾습니다.</p>
    </div><button type="button" disabled={blocked || submitting} onClick={onRetry}>
      <Icon name="reset" size={15}/>{submitting || working ? '주소 변환 중…' : '주소 변환 재시도'}
    </button></div>
    {result ? <div aria-live="polite" aria-atomic="true">
      <div className="geo-subhead"><strong>최근 재시도</strong><span>{phase}</span>
        <time dateTime={result.finishedAt || result.startedAt}>
          {stamp(result.finishedAt || result.startedAt)} (한국)</time></div>
      <dl className="geo-counts">
        {([
          ['변환 성공', result.success, 'success'], ['주소 미매칭', result.unmatched, ''],
          ['요청 오류', result.errors, ''], ['미시도', result.unattempted, ''], ['기존 좌표 재사용', result.reused, ''],
        ] as const).map(([label, value, tone]) => <div key={label} className={tone}>
          <dt>{label}</dt><dd>{count(value)}<small>건</small></dd></div>)}
      </dl>
      <p>고유 주소 {count(result.total)}건 · 재시도 대상 {count(target)}건 중 {count(attempted)}건 처리
        {result.missingAddress > 0 && ` · 주소 없는 공고 ${count(result.missingAddress)}건 제외`}</p>
      {result.reason && <p className="diagnostic-text"><Icon name="info" size={14}/> {result.reason}</p>}
    </div> : <p className="geo-empty">아직 수동 재시도 기록이 없습니다. 실행하면 이번 결과를 여기에 표시합니다.</p>}
  </section>
}
