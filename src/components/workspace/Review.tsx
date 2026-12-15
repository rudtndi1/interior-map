import { useState } from 'react'
import type { Project } from '../../types'
import { Icon } from '../Icons'
import { BlockHead, Empty, Info, MaterialForm, blank, documentHref, labelProject, message, payload, request, useRead } from './shared'
import type { MaterialFields, Review as ReviewCandidate } from './shared'

export function Review({ projects, onChange }: { projects: Project[]; onChange: () => void }) {
  const queue = useRead<ReviewCandidate[]>('material-reviews', [])
  const [selection, setSelection] = useState<number | null>(null)
  const [notice, setNotice] = useState('')
  const current = queue.data.find(entry => entry.id === selection) ?? queue.data[0]
  function complete(entry: ReviewCandidate, text: string) {
    queue.setData(items => items.filter(item => item.id !== entry.id)); setSelection(null); setNotice(text); onChange()
  }
  return <section className="mw-panel"><BlockHead title="추출 후보 검토" eyebrow="VERIFICATION QUEUE" icon="search" detail="원문과 후보를 대조하세요. 승인한 내용만 단지의 정식 자재 카드가 됩니다." actions={<span className="mw-tag">확인 대기 {queue.data.length}건</span>} />
    <Info error>{queue.error}</Info><Info>{notice}</Info>
    {current ? <div className="mw-review-layout"><nav aria-label="추출 후보 목록" className="mw-review-list">{queue.data.map(entry => <button type="button" key={entry.id} aria-pressed={entry.id === current.id} onClick={() => { setSelection(entry.id); setNotice('') }}>
      <span className="mw-eyebrow">{entry.page ? `${entry.page}쪽` : '붙여넣은 원문'} · {entry.item_guess}</span><strong>{entry.raw_line}</strong><span>{labelProject(projects, entry.project_id)}</span>
    </button>)}</nav><ReviewDetail key={current.id} entry={current} project={projects.find(project => project.id === current.project_id)} onDone={text => complete(current, text)} /></div> : <Empty icon="check" title={queue.busy ? '추출 후보를 불러오는 중입니다' : '확인 대기 중인 후보가 없습니다'} detail="단지 상세의 ‘첨부·출처’에서 PDF 또는 붙여넣은 원문을 선택해 후보를 추출하세요." />}
  </section>
}
function ReviewDetail({ entry, project, onDone }: { entry: ReviewCandidate; project?: Project; onDone: (notice: string) => void }) {
  const [exclude, setExclude] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const href = documentHref(entry.source_kind, entry.source_value, entry.page)
  const heading = `${entry.source_title}${entry.page ? ` · ${entry.page}쪽` : ''}`
  async function approve(form: MaterialFields) {
    await request(`material-reviews/${entry.id}/approve`, payload('POST', form)); onDone('후보를 승인해 단지 자재 기록에 추가했습니다.')
  }
  async function dismiss() {
    setBusy(true); setError('')
    try { await request(`material-reviews/${entry.id}/exclude`, { method: 'POST' }); onDone('후보를 제외했습니다. 자재 카드에는 추가되지 않았습니다.') }
    catch (err) { setError(message(err)) } finally { setBusy(false) }
  }
  return <div className="mw-review-detail mw-stack"><div className="mw-inset"><div className="mw-review-heading"><div><span className="mw-eyebrow">SOURCE EXCERPT</span><h3>{heading}</h3><p className="mw-hint">{project?.name ?? `단지 ${entry.project_id}`}{project?.sample ? ' · 예시 단지' : ''}</p></div>{href && <a className="mw-btn" href={href} target="_blank" rel="noreferrer"><Icon name="link" size={15} />해당 페이지 열기</a>}</div><pre className="mw-excerpt">{entry.excerpt || entry.raw_line}</pre></div>
    <div className="mw-inset"><span className="mw-eyebrow">CANDIDATE RECORD</span><h3>승인할 내용 수정</h3><p className="mw-hint">품목·공간은 원문에서 찾은 후보입니다. 확인한 값으로 수정하고, 나머지는 ‘미확인’으로 남길 수 있습니다.</p>
      {exclude ? <div className="mw-confirm"><p>이 후보를 확인 대기에서 제외할까요?</p><Info error>{error}</Info><div className="mw-actions"><button type="button" className="mw-btn" disabled={busy} onClick={() => setExclude(false)}>취소</button><button type="button" className="mw-btn mw-danger" disabled={busy} onClick={() => void dismiss()}>{busy ? '처리 중…' : '후보 제외 확정'}</button></div></div> : <><MaterialForm initial={{ ...blank, source: heading, room: entry.room_guess, item: entry.item_guess, source_id: entry.source_id }} onSave={approve} submitTitle="수정 내용으로 승인" /><button type="button" className="mw-btn mw-danger mw-exclude" onClick={() => setExclude(true)}>후보 제외</button></>}
    </div>
  </div>
}
