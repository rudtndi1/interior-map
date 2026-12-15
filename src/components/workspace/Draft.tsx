import { useState } from 'react'
import type { Project } from '../../types'
import { Icon } from '../Icons'
import { BlockHead, Empty, Info, download, isDemo, labelProject, message, normalized, payload, request, safeUrl, shown, unique, useRead } from './shared'
import type { RecordCard } from './shared'
import { AiAssist } from './AiAssist'
import type { AiDraftResult } from './AiAssist'

const empty = { title: '마감재 검토용 초안', recommendation_ids: [] as number[], alternative_ids: [] as number[], recommendation: '', alternative: '', rationale: '', checks: '' }
type DraftFields = typeof empty
type Group = 'recommendation_ids' | 'alternative_ids'

export function Draft({ rows, projects }: { rows: RecordCard[]; projects: Project[] }) {
  const stored = useRead<DraftFields>('material-draft', empty)
  if (stored.busy) return <section className="mw-panel"><Empty icon="draft" title="저장된 초안을 불러오는 중입니다" /></section>
  if (stored.error) return <section className="mw-panel"><Info error>{stored.error}</Info><button type="button" className="mw-btn" onClick={stored.reload}>다시 불러오기</button></section>
  return <Editor initial={stored.data} rows={rows} projects={projects} />
}

function Editor({ initial, rows, projects }: { initial: DraftFields; rows: RecordCard[]; projects: Project[] }) {
  const [form, setForm] = useState(initial)
  const aiConfig=useRead<{enabled:boolean;reason:string}>('ai/status',{enabled:false,reason:''})
  const [query, setQuery] = useState('')
  const [room, setRoom] = useState('')
  const [item, setItem] = useState('')
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState<'save' | 'export' | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [aiNotice, setAiNotice] = useState('')
  const [showAi, setShowAi] = useState(false)

  const approved = rows.filter(row => !isDemo(row))
  const matched = approved.filter(row =>
    (!room || row.room === room) &&
    (!item || row.item === item) &&
    normalized([row.item, row.brand, row.product, row.source, labelProject(projects, row.project_id)].join(' ')).includes(normalized(query))
  )
  const selected = [...form.recommendation_ids, ...form.alternative_ids]
  const candidates = matched.filter(row => !selected.includes(row.id))

  function choose(group: Group, id: number) {
    if (id && !selected.includes(id) && selected.length < 80) {
      setForm({ ...form, [group]: [...form[group], id] }); setDirty(true); setNotice(''); setAiNotice('')
    }
  }
  function remove(group: Group, id: number) {
    setForm({ ...form, [group]: form[group].filter(row => row !== id) }); setDirty(true); setNotice(''); setAiNotice('')
  }
  function edit(key: 'title' | 'recommendation' | 'alternative' | 'rationale' | 'checks', value: string) {
    setForm({ ...form, [key]: value }); setDirty(true); setNotice(''); setAiNotice('')
  }

  function applyAiResult(result: AiDraftResult) {
    // Merge AI-generated IDs and text into form — user must review and manually save
    setForm(prev => ({
      ...prev,
      recommendation_ids: result.recommendation_ids,
      alternative_ids: result.alternative_ids,
      recommendation: result.recommendation || prev.recommendation,
      alternative: result.alternative || prev.alternative,
      rationale: result.rationale || prev.rationale,
      checks: result.checks || prev.checks,
    }))
    setDirty(true)
    setShowAi(false)
    setAiNotice('AI 초안이 아래 양식에 반영되었습니다. 내용을 직접 확인하고 저장하세요. 자동 저장되지 않습니다.')
  }

  async function save(mode: 'save' | 'export') {
    setBusy(mode); setError(''); setNotice(''); setAiNotice('')
    try {
      const updated = await request<DraftFields>('material-draft', payload('PUT', form))
      setForm(updated); setDirty(false)
      if (mode === 'export') await download('material-draft/export', '마감재-검토용-초안.xlsx', projects)
      setNotice(mode === 'save' ? '검토용 초안을 저장했습니다.' : '검토용 초안을 저장하고 엑셀을 내려받았습니다.')
    } catch (err) { setError(message(err)) } finally { setBusy(null) }
  }

  const groups = [
    { key: 'recommendation_ids', title: '추천안', noMatch: '선택한 추천 자재가 없습니다.' },
    { key: 'alternative_ids', title: '대안', noMatch: candidates.length ? '선택한 대안이 없습니다.' : '현재 조건에 맞는 추가 대안이 없습니다.' },
  ] as const

  // Only records matching the current conditions are eligible for AI review.
  const aiCandidateIds = matched.slice(0,80).map(row=>row.id)
  return (
    <div className="mw-stack">
      <section className="mw-panel">
        <BlockHead
          title="마감재 초안 편집"
          eyebrow="REVIEW DRAFT"
          icon="draft"
          detail="확인한 정식 자재만 선택해 근거 단지와 출처를 남기세요. 최종 사양은 이 초안을 검토한 뒤 결정하세요."
          actions={<span className="mw-tag mw-tag-demo">검토용 초안</span>}
        />

        {/* AI assist panel */}
        <div className="mw-ai-section">
          <div className="mw-ai-toggle">
            <button
              type="button"
              className="mw-btn"
              onClick={() => { setShowAi(v => !v); setAiNotice('') }}
              disabled={busy !== null || !aiConfig.data.enabled}
            >
              <Icon name="book" size={15} />
              {showAi ? 'AI 초안 접기' : 'AI 초안 생성'}
            </button>
            <span className="mw-hint">{aiConfig.data.enabled?'전송 항목을 확인한 뒤 생성합니다.':'AI 미연결 · 수동 작성과 엑셀 저장을 이용할 수 있습니다.'}</span>
          </div>
          {showAi && (
            <AiAssist
              candidateIds={aiCandidateIds}
              onResult={applyAiResult}
              disabled={busy !== null}
            />
          )}
          {aiNotice && (
            <p className="mw-notice mw-notice-ai">
              <Icon name="info" size={17} />
              <span>{aiNotice}</span>
            </p>
          )}
        </div>

        <p className="mw-notice"><Icon name="shield" size={17} /><span><strong>수동 작성 가능</strong> · 이 화면은 사용자 확인 없이 자료를 외부로 전송하지 않습니다.</span></p>

        <fieldset className="mw-draft-fields" disabled={busy !== null}>
          <label>초안 제목
            <input value={form.title} onChange={e => edit('title', e.target.value)} maxLength={200} placeholder="마감재 검토용 초안" />
          </label>
          <div className="mw-inset">
            <span className="mw-eyebrow">ELIGIBLE RECORDS</span>
            <h3>정식 자재 후보 조건</h3>
            <p className="mw-hint">직접 기록하거나 확인 대기에서 승인한 자재만 표시됩니다. 예시와 미승인 후보는 제외합니다.</p>
            <div className="mw-filter-grid mw-draft-filters">
              <label>상품·단지 검색
                <input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="품목, 브랜드, 단지 또는 출처" />
              </label>
              <label>공간
                <select value={room} onChange={e => setRoom(e.target.value)}>
                  <option value="">공간 전체</option>
                  {unique(approved.map(row => row.room)).map(value => <option key={value}>{value}</option>)}
                </select>
              </label>
              <label>품목
                <select value={item} onChange={e => setItem(e.target.value)}>
                  <option value="">품목 전체</option>
                  {unique(approved.map(row => row.item)).map(value => <option key={value}>{value}</option>)}
                </select>
              </label>
            </div>
            <p className="mw-hint" role="status">현재 조건에 맞는 자재 {matched.length}건 · 선택 가능한 자재 {candidates.length}건</p>
          </div>

          <div className="mw-draft-groups">
            {groups.map(group => (
              <section key={group.key} className="mw-inset">
                <h3>{group.title}</h3>
                <label>{group.title}에 넣을 자재
                  <select
                    value=""
                    onChange={e => choose(group.key, Number(e.target.value))}
                    disabled={!candidates.length || selected.length >= 80}
                  >
                    <option value="">{candidates.length ? '정식 자재 선택' : '조건에 맞는 추가 자재 없음'}</option>
                    {candidates.map(row => (
                      <option key={row.id} value={row.id}>
                        {labelProject(projects, row.project_id)} · {row.unit_type} · {row.room} · {row.item}{row.product ? ` · ${row.product}` : ''}
                      </option>
                    ))}
                  </select>
                </label>
                {form[group.key].length ? (
                  <ul className="mw-draft-evidence">
                    {form[group.key].map(id => {
                      const row = approved.find(value => value.id === id)
                      const href = row ? safeUrl(row.source) : ''
                      return (
                        <li key={id}>
                          <div>
                            <strong>{row ? `${row.item}${row.product ? ` · ${row.product}` : ''}` : `자재 ${id}`}</strong>
                            <p>{row ? labelProject(projects, row.project_id) : '기록을 불러오지 못했습니다.'}</p>
                            {row && (
                              <p>
                                {href ? <a href={href} target="_blank" rel="noreferrer">출처 열기</a> : `출처: ${shown(row.source)}`}
                                {' · 확인일: '}{shown(row.verified_date)}
                              </p>
                            )}
                          </div>
                          <button type="button" className="mw-btn" onClick={() => remove(group.key, id)}>제외</button>
                        </li>
                      )
                    })}
                  </ul>
                ) : (
                  <p className="mw-hint">{group.noMatch}</p>
                )}
              </section>
            ))}
          </div>

          <div className="mw-form-grid mw-form-two">
            {([['recommendation', '추천안 내용'], ['alternative', '대안 내용'], ['rationale', '선정 근거'], ['checks', '확인할 사항']] as const).map(([key, title]) => (
              <label key={key}>{title}
                <textarea
                  rows={5}
                  maxLength={6000}
                  value={form[key]}
                  onChange={e => edit(key, e.target.value)}
                  placeholder={key === 'alternative' && !form.alternative_ids.length ? '선택된 대안 없음' : '사용자가 직접 검토한 내용만 입력하세요.'}
                />
              </label>
            ))}
          </div>
        </fieldset>

        <Info error>{error}</Info>
        <Info>{notice}</Info>
        <div className="mw-actions mw-form-actions">
          <span className="mw-hint" role="status">{dirty ? '저장하지 않은 변경사항이 있습니다.' : ''}</span>
          <button type="button" className="mw-btn" disabled={busy !== null || !dirty} onClick={() => void save('save')}>
            <Icon name="check" size={16} />{busy === 'save' ? '저장 중…' : '초안 저장'}
          </button>
          <button type="button" className="mw-btn mw-primary" disabled={busy !== null} onClick={() => void save('export')}>
            <Icon name="download" size={16} />{busy === 'export' ? '내려받기 준비 중…' : '저장 후 엑셀 다운로드'}
          </button>
        </div>
      </section>
    </div>
  )
}
