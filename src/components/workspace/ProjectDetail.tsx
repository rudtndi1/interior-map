import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { Project } from '../../types'
import { grades } from '../../types'
import { Icon } from '../Icons'
import { BlockHead, Card, Empty, Info, MaterialForm, Tabs, blank, message, payload, request, safeUrl, shown, unique, useRead } from './shared'
import type { MaterialFields, RecordCard, Source } from './shared'
import { Sources } from './Sources'

type DetailTab = 'overview' | 'materials' | 'sources'
const number = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 1 })
const sqmFormat = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 4 })
const money = (value: number | null) => typeof value === 'number' && Number.isFinite(value) && value > 0 ? `${number.format(value)}만원` : '미확인'
const area = (value: number | null) => typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null

export function ProjectDetail(props: { project: Project; onClose: () => void; onChange: () => void }) {
  return <Detail key={props.project.id} {...props} />
}
function Detail({ project, onClose, onChange }: { project: Project; onClose: () => void; onChange: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  const firstTab = useRef<HTMLElement | null>(null)
  const [tab, setTab] = useState<DetailTab>('overview')
  const [unitType, setUnitType] = useState('')
  const [room, setRoom] = useState('')
  const [editor, setEditor] = useState<number | 'new' | null>(null)
  const [grade, setGrade] = useState(project.grade || '미지정')
  const [busy, setBusy] = useState(false)
  const [added, setAdded] = useState<number | null>(null)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const q = `?project_id=${encodeURIComponent(project.id)}`
  const materials = useRead<RecordCard[]>(`materials${q}`, [])
  const sources = useRead<Source[]>(`material-sources${q}`, [])
  const basket = useRead<number[]>('material-basket', [])
  const gradeStore = useRead<Record<string, string>>('grades', {})
  const savedGrade = gradeStore.data[project.id] ?? (project.grade || '미지정')
  useEffect(() => { setGrade(savedGrade) }, [savedGrade])
  useEffect(() => {
    const element = dialog.current
    firstTab.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    if (element && !element.open) element.showModal()
    closeButton.current?.focus()
    return () => { if (element?.open) element.close(); firstTab.current?.focus() }
  }, [])
  const units = unique([...project.models.map(model => model.type), ...materials.data.map(item => item.unit_type)])
  const roomList = unique(materials.data.filter(item => !unitType || item.unit_type === unitType).map(item => item.room))
  const visible = materials.data.filter(item => (!unitType || item.unit_type === unitType) && (!room || item.room === room))
  const selected = typeof editor === 'number' ? materials.data.find(item => item.id === editor) : undefined
  const link = safeUrl(project.link)
  function changeTab(value: DetailTab) { setTab(value); setError(''); setNotice(''); setEditor(null) }
  async function saveGrade(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError(''); setNotice('')
    try {
      await request(`grades/${encodeURIComponent(project.id)}`, payload('PUT', { grade: grade === '미지정' ? '' : grade }))
      gradeStore.setData(current => ({ ...current, [project.id]: grade })); onChange(); setNotice('사용자 지정 등급을 저장했습니다.')
    } catch (err) { setError(message(err)) } finally { setBusy(false) }
  }
  async function saveMaterial(form: MaterialFields) {
    const saved = await request<RecordCard>(selected ? `materials/${selected.id}` : `materials${q}`, payload(selected ? 'PUT' : 'POST', form))
    materials.setData(current => [saved, ...current.filter(item => item.id !== saved.id)]); setEditor(null); setNotice('자재 기록을 저장했습니다.'); onChange()
  }
  async function toggle(item: RecordCard) {
    setAdded(item.id); setError(''); setNotice('')
    const exists = basket.data.includes(item.id)
    try { await request(`material-basket/${item.id}`, { method: exists ? 'DELETE' : 'PUT' }); basket.setData(current => exists ? current.filter(id => id !== item.id) : [...current, item.id]); setNotice(exists ? '담은 목록에서 제외했습니다.' : '‘품목 비교’의 담은 자재에 추가했습니다.') }
    catch (err) { setError(message(err)) } finally { setAdded(null) }
  }
  return <dialog ref={dialog} className="mw-dialog" aria-labelledby="mw-project-title" onCancel={e => { e.preventDefault(); onClose() }}>
    <header className="mw-drawer-head"><div><span className="mw-eyebrow">PROJECT / DETAIL</span><div className="mw-title-row"><h2 id="mw-project-title">{project.name}</h2>{project.sample && <span className="mw-tag mw-tag-demo">예시 단지</span>}</div><p><Icon name="pin" size={16} />{shown(project.address)}</p></div>
      <button ref={closeButton} className="mw-btn mw-square" type="button" aria-label="단지 상세 닫기" onClick={onClose}><Icon name="close" size={19} /></button>
    </header>
    <div className="mw-drawer-nav"><Tabs<DetailTab> value={tab} onChange={changeTab} label="단지 상세 보기" options={[{ key: 'overview', label: '공고·분양가' }, { key: 'materials', label: '공간별 자재', count: materials.data.length }, { key: 'sources', label: '첨부·출처', count: sources.data.length }]} /></div>
    <div className="mw-drawer-content mw-stack"><Info error>{error || materials.error || sources.error || basket.error || gradeStore.error}</Info><Info>{notice}</Info>
      {tab === 'overview' && <><section className="mw-panel"><BlockHead title="단지 공고 정보" eyebrow="ANNOUNCEMENT" icon="buildings" actions={link ? <a className="mw-btn" href={link} target="_blank" rel="noreferrer"><Icon name="link" size={16} />공고 원문 열기</a> : undefined} />
        <dl className="mw-facts"><div><dt>공고일</dt><dd>{shown(project.date)}</dd></div><div><dt>총 세대수</dt><dd>{project.households != null ? `${number.format(project.households)}세대` : '미확인'}</dd></div><div><dt>시공사</dt><dd>{shown(project.builder)}</dd></div><div><dt>공고 링크</dt><dd>{link ? <a href={link} target="_blank" rel="noreferrer">원문 보기</a> : '미확인'}</dd></div><div><dt>접수 시작일</dt><dd>{shown(project.start)}</dd></div><div><dt>접수 종료일</dt><dd>{shown(project.end)}</dd></div></dl>
        <form className="mw-grade-row" onSubmit={saveGrade}><label>사용자 지정 등급<select value={grade} disabled={busy} onChange={e => setGrade(e.target.value)}>{grades.map(value => <option key={value}>{value}</option>)}</select></label><button className="mw-btn" disabled={busy || grade === savedGrade} type="submit">{busy ? '저장 중…' : '등급 저장'}</button><p className="mw-hint">등급은 분양가로 자동 결정하지 않습니다.</p></form>
      </section><section className="mw-panel"><BlockHead title="주택형별 분양가" eyebrow="UNIT PRICING" icon="compare" detail="평당가는 공급면적이 확인된 주택형의 최고 분양가를 기준으로 계산한 참고값입니다." />
        {project.models.length ? <div className="mw-table-wrap"><table className="mw-table"><thead><tr><th>주택형</th><th>공급면적</th><th>최고 분양가</th><th>평당 참고가</th></tr></thead><tbody>{project.models.map((model, index) => {
          const sqm = area(model.area)
          return <tr key={`${model.type}-${index}`}><th scope="row">{shown(model.type)}</th><td>{sqm ? `${sqmFormat.format(sqm)}㎡` : '미확인'}</td><td>{money(model.amount)}</td><td>{sqm && model.amount ? money(model.amount / (sqm / 3.305785)) : '미확인'}</td></tr>
        })}</tbody></table></div> : <Empty icon="compare" title="확인된 주택형이 없습니다" detail="공고의 공급면적·분양가를 확인한 뒤 표시합니다." />}
      </section></>}
      {tab === 'materials' && <section className="mw-panel"><BlockHead title="공간별 자재 카드" eyebrow="FINISH SCHEDULE" icon="layers" detail="주택형을 고른 뒤 공간별로 기록을 확인하세요." actions={<button className="mw-btn mw-primary" type="button" onClick={() => { setEditor('new'); setNotice('') }}>＋ 자재 입력</button>} />
        {editor !== null && <div className="mw-inset"><h3>{selected ? '자재 기록 수정' : '새 자재 기록'}</h3><p className="mw-hint">확인하지 못한 값은 비워 두면 ‘미확인’으로 표시됩니다.</p><MaterialForm key={editor} initial={selected ?? { ...blank, unit_type: unitType, room }} sources={sources.data} onSave={saveMaterial} onCancel={() => setEditor(null)} /></div>}
        <Tabs<string> value={unitType} onChange={value => { setUnitType(value); setRoom('') }} label="주택형 선택" options={[{ key: '', label: '전체 주택형' }, ...units.map(key => ({ key, label: key }))]} />
        {roomList.length > 0 && <Tabs<string> value={room} onChange={setRoom} label="공간 선택" options={[{ key: '', label: '전체 공간' }, ...roomList.map(key => ({ key, label: key }))]} />}
        {visible.length ? <div className="mw-card-grid">{visible.map(item => <Card key={item.id} item={item} source={sources.data.find(source => source.id === item.source_id)} actions={<>
          {!item.example && <button type="button" className="mw-btn" onClick={() => { setEditor(item.id); setNotice(''); dialog.current?.querySelector('.mw-drawer-content')?.scrollTo({ top: 0 }) }}>수정</button>}
          <button type="button" className="mw-btn" aria-pressed={basket.data.includes(item.id)} onClick={() => void toggle(item)} disabled={added !== null || basket.busy}><Icon name="bookmark" size={15} />{basket.data.includes(item.id) ? '담기 해제' : '자재 담기'}</button>
        </>} />)}</div> : <Empty title={materials.busy ? '자재 기록을 불러오는 중입니다' : '이 조건에 해당하는 자재 기록이 없습니다'} detail="직접 입력하거나 첨부 자료에서 확인한 후보를 승인하면 카드로 볼 수 있습니다." />}
      </section>}
      {tab === 'sources' && <Sources projectId={project.id} items={sources.data} onChange={() => { sources.reload(); onChange() }} />}
    </div>
  </dialog>
}
