import { useState } from 'react'
import type { Project } from '../../types'
import { grades } from '../../types'
import { Icon } from '../Icons'
import { BlockHead, Empty, Info, labelProject, isDemo, message, normalized, request, unique, useRead } from './shared'
import type { RecordCard } from './shared'
import { MaterialCard, groupMaterials } from './MaterialCard'
import { PurchaseRequests } from './Purchase'
export function useBasket() {
  const data = useRead<number[]>('material-basket', [])
  const [busy, setBusy] = useState<number | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  async function toggle(id: number) {
    const exists = data.data.includes(id)
    setBusy(id); setError(''); setNotice('')
    try {
      await request(`material-basket/${id}`, { method: exists ? 'DELETE' : 'PUT' })
      data.setData(current => exists ? current.filter(item => item !== id) : [...new Set([...current, id])]); setNotice(exists ? '담은 목록에서 제외했습니다.' : '비교 작업공간에 자재를 담았습니다.')
    } catch (err) { setError(message(err)) } finally { setBusy(null) }
  }
  return { ids: data.data, toggle, busy, loading: data.busy, error: data.error || error, notice, reload: data.reload }
}
export type Basket = ReturnType<typeof useBasket>
export function BasketButton({ item, basket }: { item: RecordCard; basket: Basket }) {
  return <button type="button" className="mw-btn" aria-pressed={basket.ids.includes(item.id)} disabled={basket.loading || basket.busy !== null} onClick={() => void basket.toggle(item.id)}><Icon name="bookmark" size={15} />{basket.ids.includes(item.id) ? '담기 해제' : '자재 담기'}</button>
}
const any = { query: '', region: '', grade: '', room: '', item: '', brand: '' }
export function Library({ rows, projects, basket, open, loading, actual }: { rows: RecordCard[]; projects: Project[]; basket: Basket; open: (project: Project) => void; loading: boolean; actual?: boolean }) {
  const [filters, setFilters] = useState(any)
  const [includeExamples, setIncludeExamples] = useState(true)
  const lookup = new Map(projects.map(p => [p.id, p]))
  const hasReal = actual ?? projects.some(p => !p.sample)
  const exampleCount = rows.filter(isDemo).length
  const realCount = rows.length - exampleCount
  const base = includeExamples ? rows : rows.filter(row => !isDemo(row))
  const options = {
    region: unique(base.flatMap(row => { const p = lookup.get(row.project_id); return [p?.region || '', p?.district || ''] })), grade: grades,
    room: unique(base.map(row => row.room)), item: unique(base.map(row => row.item)), brand: unique(base.map(row => row.brand)),
  }
  const result = base.filter(row => {
    const p = lookup.get(row.project_id)
    return (!filters.region || p?.region === filters.region || p?.district === filters.region) &&
      (!filters.grade || (p?.grade || '미지정') === filters.grade) && (!filters.room || row.room === filters.room) &&
      (!filters.item || row.item === filters.item) && (!filters.brand || row.brand === filters.brand) &&
      (!filters.query.trim() || normalized([row.item, row.product, row.brand, row.room, row.unit_type, p?.name, p?.address].join(' ')).includes(normalized(filters.query)))
  })
  const selects = [['region', '지역'], ['grade', '가격 기준 등급'], ['room', '공간'], ['item', '품목'], ['brand', '브랜드']] as const
  const matchedExamples = result.filter(isDemo).length
  const emptyTitle = loading ? '자재 기록을 불러오는 중입니다' : base.length ? '조건에 맞는 자재가 없습니다' : '등록된 정식 자재가 없습니다'
  const emptyDetail = loading ? undefined : base.length ? '검색어를 바꾸거나 필터를 초기화해 보세요.'
    : hasReal ? '지도에서 단지를 열어 자재를 입력하거나, 확인 대기에서 추출 후보를 검토하세요.'
    : exampleCount ? '사용법 안내용 예시를 켜서 화면을 둘러볼 수 있습니다.' : '단지 상세에서 자재를 입력하거나, 확인 대기에서 추출 후보를 검토하세요.'
  return <div className="mw-stack"><section className="mw-panel"><BlockHead title="자재 검색" eyebrow="FILTERS" icon="filter" detail="단지와 주택형에 연결된 마감재 기록을 찾아보세요." actions={<><button className="mw-btn" type="button" onClick={() => { setFilters(any); setIncludeExamples(true) }}><Icon name="reset" size={15} />초기화</button><a className="mw-btn mw-primary" href="#review"><Icon name="book" size={16} />확인 대기<Icon name="arrow" size={14} /></a></>} />
    <div className="mw-search"><Icon name="search" size={17} /><input type="search" aria-label="자재 또는 단지 검색" placeholder="품목, 상품명, 단지 또는 주소 검색" value={filters.query} onChange={e => setFilters({ ...filters, query: e.target.value })} /></div>
    <div className="mw-filter-grid">{selects.map(([key, label]) => <label key={key}>{label}<select value={filters[key]} onChange={e => setFilters({ ...filters, [key]: e.target.value })}><option value="">{label} 전체</option>{filters[key] && !options[key].some(option => option === filters[key]) && <option>{filters[key]}</option>}{options[key].map(option => <option key={option}>{option}</option>)}</select></label>)}</div>
    {exampleCount > 0 && <div className="mw-library-options"><label className="mw-checkbox"><input type="checkbox" checked={includeExamples} onChange={e => setIncludeExamples(e.target.checked)} />사용법 안내용 예시 포함</label></div>}
  </section><section className="mw-panel"><BlockHead title={`자재 기록 ${result.length}건`} eyebrow="MATERIAL LIBRARY" icon="layers" detail="카드에서 같은 품목을 담거나 단지 상세에서 자재 기록을 추가·수정하세요." actions={<span className="mw-tag"><Icon name="bookmark" size={14} />담은 자재 {basket.ids.length}건</span>} />
    {!loading && <div className="mw-library-stats" role="status"><span className="mw-tag">정식 {result.length - matchedExamples}건</span>{includeExamples && exampleCount > 0 && <span className="mw-tag mw-tag-demo">예시 {matchedExamples}건</span>}</div>}
    {!loading && !realCount && matchedExamples > 0 && <p className="mw-notice"><Icon name="info" size={17} /><span>아직 정식 자재 기록이 없습니다. 아래의 예시는 화면 사용법을 보여주는 자료이며 실제 마감재 사양이 아닙니다.</span></p>}
    <Info error>{basket.error}</Info><Info>{basket.notice}</Info>
    {result.length ? <div className="mc-grid">{groupMaterials(result).map(group => {
      const project = lookup.get(group.projectId)
      return <MaterialCard key={group.key} group={group} projectName={labelProject(projects, group.projectId)} actions={<>{project && <button className="mw-btn" type="button" onClick={() => open(project)}>단지 상세 <Icon name="arrow" size={14} /></button>}<BasketButton item={group.primary} basket={basket} /></>} />
    })}</div> : <Empty title={emptyTitle} detail={emptyDetail} />}
  </section><PurchaseRequests projects={projects} /></div>
}
