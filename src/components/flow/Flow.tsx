import { useEffect, useMemo, useRef, useState } from 'react'
import type { Project, Page } from '../../types'
import { grades, gradeClass } from '../../types'
import { BrandMark, Icon } from '../Icons'
import LiveMap from '../LiveMap'
import './flow.css'

function priceText(project: Project) {
  return typeof project.price_per_pyeong === 'number'
    ? `평당 ${Math.round(project.price_per_pyeong).toLocaleString()}만원`
    : '평당가 미확인'
}
function regionText(project: Project) {
  return [project.region, project.district].filter(Boolean).join(' ') || project.address || '지역 미확인'
}
const sortedUnique = (values: string[]) => [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ko'))

export function Flow({ projects, loading, error, refresh, navigate }: {
  projects: Project[]; loading: boolean; error?: string; refresh: () => void; navigate: (page: Page) => void
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const selected = projects.find(project => project.id === selectedId) || null
  const step: number = 1
  return <div className="flow">
    <header className="flow-top">
      <button type="button" className="flow-brand" onClick={() => { setSelectedId(null) }} aria-label="스펙 아틀라스 지도 홈">
        <BrandMark /><span>SPEC<em>ATLAS</em></span>
      </button>
      <ol className="flow-steps" aria-label="진행 단계">
        <li className={step === 1 ? 'is-active' : ''}><b>1</b>지도</li>
        <li className={step === 2 ? 'is-active' : ''}><b>2</b>단지 정보</li>
        <li className={step === 3 ? 'is-active' : ''}><b>3</b>자재</li>
      </ol>
      <details className="flow-more">
        <summary>더보기</summary>
        <div>
          <button type="button" onClick={() => navigate('compare')}>품목 비교</button>
          <button type="button" onClick={() => navigate('draft')}>제안서 초안</button>
          <button type="button" onClick={() => navigate('review')}>확인 대기</button>
          <button type="button" onClick={() => navigate('settings')}>설정 · 진단</button>
        </div>
      </details>
    </header>
    {error && <div className="flow-error" role="status"><Icon name="info" size={15} />{error}</div>}
    {loading ? <div className="flow-loading" role="status"><span className="spinner" />단지를 불러오는 중…</div>
      : <MapStage projects={projects} selectedId={selectedId} onPick={project => setSelectedId(project.id)} navigate={navigate} />}
    {/* selected will be used by the project panel in step 2 */}
    <span hidden>{selected?.id}{refresh ? '' : ''}</span>
  </div>
}

function MapStage({ projects, selectedId, onPick, navigate }: {
  projects: Project[]; selectedId: string | null; onPick: (project: Project) => void; navigate: (page: Page) => void
}) {
  const [grade, setGrade] = useState('')
  const [region, setRegion] = useState('')
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(60)
  const listRef = useRef<HTMLDivElement>(null)
  const itemRefs = useRef(new Map<string, HTMLButtonElement>())
  const regions = useMemo(() => sortedUnique(projects.map(project => project.region)), [projects])
  const filtered = useMemo(() => {
    const word = query.trim().toLocaleLowerCase('ko')
    return projects.filter(project => {
      if (grade && (project.grade || '미지정') !== grade) return false
      if (region && project.region !== region) return false
      if (word && ![project.name, project.address, project.district, project.region].join(' ').toLocaleLowerCase('ko').includes(word)) return false
      return true
    })
  }, [projects, grade, region, query])
  useEffect(() => { setLimit(60) }, [grade, region, query])
  useEffect(() => {
    if (!selectedId) return
    const index = filtered.findIndex(project => project.id === selectedId)
    if (index >= limit) { setLimit(index + 1); return }
    itemRefs.current.get(selectedId)?.scrollIntoView({ block: 'nearest' })
  }, [selectedId, filtered, limit])
  const shown = filtered.slice(0, limit)
  const active = Object.values(grade ? { grade } : {}).length + (region ? 1 : 0) + (query.trim() ? 1 : 0)
  return <div className="flow-body">
    <aside className="flow-side" aria-label="단지 목록과 필터">
      <div className="flow-side-head">
        <div className="flow-side-title">
          <h1>단지 찾기</h1>
          <span>{filtered.length.toLocaleString()}곳</span>
        </div>
        <label className="flow-search">
          <Icon name="search" size={16} />
          <input type="search" value={query} placeholder="단지명, 주소 검색" aria-label="단지명, 주소 검색" onChange={event => setQuery(event.target.value)} />
          {query && <button type="button" aria-label="검색어 지우기" onClick={() => setQuery('')}><Icon name="close" size={14} /></button>}
        </label>
        <div className="flow-filters">
          <label>등급
            <select value={grade} aria-label="등급" onChange={event => setGrade(event.target.value)}>
              <option value="">전체 등급</option>
              {grades.map(value => <option key={value}>{value}</option>)}
            </select>
          </label>
          <label>지역
            <select value={region} aria-label="지역" onChange={event => setRegion(event.target.value)}>
              <option value="">전체 지역</option>
              {regions.map(value => <option key={value}>{value}</option>)}
            </select>
          </label>
          {active > 0 && <button type="button" className="flow-reset" onClick={() => { setGrade(''); setRegion(''); setQuery('') }}><Icon name="reset" size={13} />초기화</button>}
        </div>
        <div className="flow-legend" aria-label="등급 색 안내">
          {grades.filter(value => value !== '미지정').map(value => <span key={value}><i className={'grade-dot ' + gradeClass(value)} />{value}</span>)}
        </div>
      </div>
      <div className="flow-list" ref={listRef} role="list" aria-label="단지 목록">
        {shown.map(project => {
          const isActive = project.id === selectedId
          return <button key={project.id} type="button" role="listitem" ref={element => { if (element) itemRefs.current.set(project.id, element); else itemRefs.current.delete(project.id) }}
            className={'flow-item ' + (isActive ? 'is-active' : '')} aria-current={isActive ? 'true' : undefined} onClick={() => onPick(project)}>
            <span className={'grade-tag ' + gradeClass(project.grade)}><i />{project.grade || '미지정'}</span>
            <span className="flow-item-main">
              <strong>{project.name}</strong>
              <small>{regionText(project)}</small>
            </span>
            <span className="flow-item-price">{priceText(project)}</span>
          </button>
        })}
        {!shown.length && <div className="flow-empty"><Icon name="search" size={24} /><strong>조건에 맞는 단지가 없습니다</strong><p>검색어나 등급·지역 필터를 바꿔 보세요.</p></div>}
        {filtered.length > shown.length && <button type="button" className="flow-more-list" onClick={() => setLimit(value => value + 60)}>
          다음 단지 더 보기 ({shown.length.toLocaleString()} / {filtered.length.toLocaleString()})
        </button>}
      </div>
    </aside>
    <div className="flow-map" aria-label="단지 분포 지도">
      <LiveMap projects={filtered} onSelect={onPick} onSettings={() => navigate('settings')} resetKey={0} selectedId={selectedId} />
    </div>
  </div>
}
