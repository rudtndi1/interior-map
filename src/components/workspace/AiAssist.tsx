import { useEffect, useState } from 'react'
import { Icon } from '../Icons'
import { Info, message, request } from './shared'

type AiStatus = { enabled: boolean; recipient: string; reason: string }

type AiFlag = {
  alias: string
  room: string
  category: string
  has_source: boolean
  brand_verified: boolean
  spec_verified: boolean
  date_present: boolean
}

type PreviewResult = { count: number; flags: AiFlag[] }

export type AiDraftResult = {
  recommendation_ids: number[]
  alternative_ids: number[]
  recommendation: string
  alternative: string
  rationale: string
  checks: string
  ai_generated: boolean
}

type Phase = 'idle' | 'preview' | 'confirm'

export function AiAssist({
  candidateIds,
  onResult,
  disabled,
}: {
  candidateIds: number[]
  onResult: (result: AiDraftResult) => void
  disabled?: boolean
}) {
  const [status, setStatus] = useState<AiStatus | null>(null)
  const [statusError, setStatusError] = useState('')
  const [phase, setPhase] = useState<Phase>('idle')
  const [preview, setPreview] = useState<PreviewResult | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    setStatusError('')
    request<AiStatus>('ai/status')
      .then(setStatus)
      .catch(err => setStatusError(message(err)))
  }, [])

  // Reset preview when candidates change
  useEffect(() => {
    setPhase('idle')
    setPreview(null)
    setError('')
  }, [candidateIds.join(',')])

  if (statusError) return null
  if (!status) return null

  if (!status.enabled) {
    return (
      <div className="mw-ai-panel mw-ai-disabled">
        <span className="mw-eyebrow">AI DRAFT</span>
        <p className="mw-hint">
          <Icon name="info" size={14} />
          AI 초안 생성 비활성화 — {status.reason}
        </p>
      </div>
    )
  }

  async function loadPreview() {
    if (!candidateIds.length) {
      setError('초안 후보 자재가 없습니다. 정식 자재를 먼저 선택하세요.')
      return
    }
    setBusy(true); setError('')
    try {
      const result = await request<PreviewResult>('ai/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ candidate_ids: candidateIds }),
      })
      setPreview(result)
      setPhase('preview')
    } catch (err) {
      setError(message(err))
    } finally {
      setBusy(false)
    }
  }

  async function generate() {
    setBusy(true); setError('')
    try {
      const result = await request<AiDraftResult>('ai/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ candidate_ids: candidateIds, confirmed: true }),
      })
      onResult(result)
      setPhase('idle')
      setPreview(null)
    } catch (err) {
      setError(message(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mw-ai-panel">
      <span className="mw-eyebrow">AI DRAFT</span>
      {phase === 'idle' && (
        <div className="mw-ai-row">
          <p className="mw-hint">
            <Icon name="shield" size={14} />
            AI는 익명 플래그만 수신합니다 — 브랜드명·상품명·첨부파일은 전송되지 않습니다.
            수신처: <strong>{status.recipient}</strong>
          </p>
          <button
            type="button"
            className="mw-btn"
            disabled={disabled || busy || !candidateIds.length}
            onClick={loadPreview}
          >
            <Icon name="book" size={15} />
            {busy ? '확인 중…' : '전송 내용 미리보기'}
          </button>
        </div>
      )}

      {phase === 'preview' && preview && (
        <div className="mw-ai-preview">
          <p className="mw-hint">
            아래 익명 플래그 정보만 <strong>{status.recipient}</strong>에 전송됩니다.
            브랜드·상품·출처 원문과 첨부파일은 포함되지 않습니다.
            결과는 사용자 확인 전에 자동 저장되지 않습니다.
          </p>
          <div className="mw-table-wrap" tabIndex={0} aria-label="전송 예정 플래그 목록">
            <table className="mw-table mw-ai-table">
              <thead>
                <tr>
                  <th>별칭</th><th>공간</th><th>품목</th>
                  <th>출처</th><th>브랜드</th><th>규격</th><th>확인일</th>
                </tr>
              </thead>
              <tbody>
                {preview.flags.map(f => (
                  <tr key={f.alias}>
                    <td>{f.alias}</td>
                    <td>{f.room}</td>
                    <td>{f.category}</td>
                    <td>{f.has_source ? '있음' : '없음'}</td>
                    <td>{f.brand_verified ? '확인' : '미확인'}</td>
                    <td>{f.spec_verified ? '확인' : '미확인'}</td>
                    <td>{f.date_present ? '있음' : '없음'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mw-hint">
            전송 항목: 익명 플래그 {preview.count}건 · 모델: {status.recipient}
          </p>
          <div className="mw-actions">
            <button
              type="button"
              className="mw-btn"
              disabled={busy}
              onClick={() => { setPhase('idle'); setPreview(null); setError('') }}
            >
              취소
            </button>
            <button
              type="button"
              className="mw-btn mw-primary"
              disabled={busy}
              onClick={generate}
            >
              <Icon name="check" size={15} />
              {busy ? '생성 중…' : '전송 확인 후 생성'}
            </button>
          </div>
        </div>
      )}

      <Info error>{error}</Info>
    </div>
  )
}
