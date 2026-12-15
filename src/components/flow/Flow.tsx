import { useEffect, useMemo, useRef, useState } from 'react'
import type { Project, Page } from '../../types'
import { grades, gradeClass } from '../../types'
import { BrandMark, Icon } from '../Icons'
import LiveMap from '../LiveMap'
import { Sources } from '../workspace/Sources'
import { ImageLightbox, groupMaterials, itemIcon, summarize, useCardImage } from '../workspace/MaterialCard'
import type { CardGroup } from '../workspace/MaterialCard'
import { PurchaseInfo } from '../workspace/Purchase'
import { MaterialForm, download, message, payload, request, safeUrl, shown, useRead } from '../workspace/shared'
import type { MaterialFields, RecordCard, Source } from '../workspace/shared'
import './flow.css'

const number = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 1 })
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
  const [stage, setStage] = useState<'map' | 'materials'>('map')
  const rows = useRead<RecordCard[]>('materials', [])
  const basket = useRead<number[]>('material-basket', [])
  const [basketBusy, setBasketBusy] = useState<number | null>(null)
  const [exporting, setExporting] = useState(false)
  const [toast, setToast] = useState('')
  const toastTimer = useRef<number | null>(null)
  const selected = projects.find(project => project.id === selectedId) || null
  const projectRows = useMemo(() => selected ? rows.data.filter(row => row.project_id === selected.id) : [], [rows.data, selected])
  const groups = useMemo(() => groupMaterials(projectRows), [projectRows])
  const step = stage === 'materials' ? 3 : selected ? 2 : 1
  const reloadData = () => { rows.reload(); refresh() }

  useEffect(() => () => { if (toastTimer.current) window.clearTimeout(toastTimer.current) }, [])
  function flash(text: string) {
    setToast(text)
    if (toastTimer.current) window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(''), 3400)
  }
  function pick(project: Project) {
    if (project.id !== selectedId) setSelectedId(project.id)
    setStage('map')
  }
  async function toggleBasket(id: number) {
    if (basketBusy != null) return
    const exists = basket.data.includes(id)
    setBasketBusy(id)
    try {
      await request(`material-basket/${id}`, { method: exists ? 'DELETE' : 'PUT' })
      basket.setData(current => exists ? current.filter(value => value !== id) : [...new Set([...current, id])])
      flash(exists ? '담은 자재에서 뺐습니다.' : '담은 자재에 담았습니다.')
    } catch (err) { flash(message(err)) } finally { setBasketBusy(null) }
  }
  async function exportBasket() {
    if (!basket.data.length || exporting) return
    setExporting(true)
    try {
      await download('material-export', '담은-자재.xlsx', projects, basket.data)
      flash(`담은 자재 ${basket.data.length}개를 엑셀로 내려받았습니다.`)
    } catch (err) { flash(message(err)) } finally { setExporting(false) }
  }

  return <div className="flow">
    <header className="flow-top">
      <button type="button" className="flow-brand" onClick={() => { setSelectedId(null); setStage('map') }} aria-label="스펙 아틀라스 지도 홈">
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
      : stage === 'materials' && selected
        ? <MaterialsStage project={selected} groups={groups} basketIds={basket.data} basketBusy={basketBusy}
          onToggleBasket={toggleBasket} onBack={() => setStage('map')} onReload={reloadData} />
        : <MapStage projects={projects} selectedId={selectedId} onPick={pick} navigate={navigate} />}
    {stage === 'map' && selected && <ProjectPanel key={selected.id} project={selected} materialCount={groups.length}
      onClose={() => setSelectedId(null)} onMaterials={() => setStage('materials')} onReload={reloadData} />}
    <button type="button" className="flow-basket" disabled={!basket.data.length || exporting}
      aria-label={basket.data.length ? `담은 자재 ${basket.data.length}개, 눌러서 엑셀로 내려받기` : '담은 자재가 없습니다'}
      title={basket.data.length ? '눌러서 엑셀로 내려받기' : '담은 자재가 없습니다'} onClick={() => void exportBasket()}>
      <Icon name="bookmark" size={17} /><span>담은 자재</span><b>{basket.data.length}</b><small>{exporting ? '만드는 중…' : '엑셀 받기'}</small>
    </button>
    {toast && <div className="flow-toast" role="status">{toast}</div>}
  </div>
}

function MapStage({ projects, selectedId, onPick, navigate }: {
  projects: Project[]; selectedId: string | null; onPick: (project: Project) => void; navigate: (page: Page) => void
}) {
  const [grade, setGrade] = useState('')
  const [region, setRegion] = useState('')
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(60)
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
  const active = (grade ? 1 : 0) + (region ? 1 : 0) + (query.trim() ? 1 : 0)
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
      <div className="flow-list" role="list" aria-label="단지 목록">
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

function ProjectPanel({ project, materialCount, onClose, onMaterials, onReload }: {
  project: Project; materialCount: number; onClose: () => void; onMaterials: () => void; onReload: () => void
}) {
  const sources = useRead<Source[]>(`material-sources?project_id=${encodeURIComponent(project.id)}`, [])
  const link = safeUrl(project.link)
  const amounts = project.models.map(model => model.amount).filter((value): value is number => typeof value === 'number' && value > 0)
  const low = amounts.length ? Math.min(...amounts) : null
  const high = amounts.length ? Math.max(...amounts) : null
  const priceSummary = low == null || high == null ? '미확인' : low === high ? `${number.format(low)}만원` : `${number.format(low)}만원 ~ ${number.format(high)}만원`
  return <aside className="flow-panel" aria-label="단지 정보">
    <header className="flow-panel-head">
      <div>
        <span className="flow-kicker">단지 정보</span>
        <h2>{project.name}</h2>
      </div>
      <button type="button" className="flow-icon" aria-label="단지 정보 닫기" onClick={onClose}><Icon name="close" size={18} /></button>
    </header>
    <div className="flow-panel-body">
      <div className="flow-grade-line">
        <span className={'grade-tag ' + gradeClass(project.grade)}><i />{project.grade || '미지정'}</span>
        <span>가격 기준 등급 · {priceText(project)}</span>
      </div>
      <dl className="flow-facts">
        <div className="flow-fact-wide"><dt>주소</dt><dd>{shown(project.address)}</dd></div>
        <div><dt>세대수</dt><dd>{project.households != null ? `${number.format(project.households)}세대` : '미확인'}</dd></div>
        <div><dt>시공사</dt><dd>{shown(project.builder)}</dd></div>
        <div className="flow-fact-wide"><dt>분양가</dt><dd>{priceSummary}</dd></div>
        <div className="flow-fact-wide"><dt>공고 링크</dt><dd>{link ? <a className="flow-inline-link" href={link} target="_blank" rel="noreferrer">공고 원문 열기 <Icon name="link" size={13} /></a> : '미확인'}</dd></div>
      </dl>
      <button type="button" className="flow-primary" onClick={onMaterials}>
        <Icon name="layers" size={17} /><span>자재 리스트</span>{materialCount > 0 && <b>{materialCount}개 품목</b>}<Icon name="arrow" size={16} />
      </button>
      <details className="flow-panel-more">
        <summary>더보기 <span>주택형별 분양가 · 첨부 자료</span></summary>
        <div className="flow-panel-more-body">
          <section>
            <h3>주택형별 분양가</h3>
            {project.models.length ? <div className="flow-table-wrap"><table className="flow-table">
              <thead><tr><th>주택형</th><th>공급면적</th><th>최고 분양가</th><th>평당가</th></tr></thead>
              <tbody>{project.models.map((model, index) => {
                const sqm = typeof model.area === 'number' && model.area > 0 ? model.area : null
                const amount = typeof model.amount === 'number' && model.amount > 0 ? model.amount : null
                return <tr key={`${model.type}-${index}`}>
                  <th scope="row">{model.type || '미확인'}</th>
                  <td>{sqm ? `${number.format(sqm)}㎡` : '미확인'}</td>
                  <td>{amount ? `${number.format(amount)}만원` : '미확인'}</td>
                  <td>{sqm && amount ? `${number.format(amount / sqm * 3.3058)}만원` : '미확인'}</td>
                </tr>
              })}</tbody>
            </table></div> : <p className="flow-muted">확인된 주택형이 없습니다.</p>}
          </section>
          <section className="flow-sources">
            <h3>첨부 자료</h3>
            <Sources projectId={project.id} items={sources.data} onChange={() => { sources.reload(); onReload() }} />
          </section>
        </div>
      </details>
    </div>
  </aside>
}

function MaterialsStage({ project, groups, basketIds, basketBusy, onToggleBasket, onBack, onReload }: {
  project: Project; groups: CardGroup[]; basketIds: number[]; basketBusy: number | null;
  onToggleBasket: (id: number) => Promise<void>; onBack: () => void; onReload: () => void
}) {
  const [detailKey, setDetailKey] = useState<string | null>(null)
  const [attachOpen, setAttachOpen] = useState(false)
  const [imageTick, setImageTick] = useState(0)
  const sources = useRead<Source[]>(`material-sources?project_id=${encodeURIComponent(project.id)}`, [])
  const detail = groups.find(group => group.key === detailKey) || null
  return <div className="flow-materials">
    <div className="flow-mat-head">
      <button type="button" className="flow-back" onClick={onBack}><Icon name="arrow" size={15} />단지 정보</button>
      <div>
        <h1>{project.name}</h1>
        <p>{groups.length ? `${groups.length}개 품목 · 카드를 눌러 자세히 보기` : '아직 등록된 자재가 없습니다'}</p>
      </div>
    </div>
    {groups.length ? <div className="flow-mat-grid">
      {groups.map(group => <MaterialTile key={`${group.key}-${imageTick}`} group={group} onClick={() => setDetailKey(group.key)} />)}
    </div> : <div className="flow-mat-empty">
      <span className="flow-tile-placeholder"><Icon name="layers" size={34} /></span>
      <strong>자재가 아직 없습니다</strong>
      <p>공고문 PDF나 원문을 첨부하면 자재 카드가 만들어집니다.</p>
      <button type="button" className="flow-primary" onClick={() => setAttachOpen(true)}>
        <Icon name="book" size={17} /><span>자료 첨부하기</span>
      </button>
    </div>}
    {detail && <MaterialDetail key={detail.key} group={detail} basketIds={basketIds} basketBusy={basketBusy}
      onToggleBasket={onToggleBasket} onClose={() => setDetailKey(null)} onReload={onReload} onImageSaved={() => setImageTick(value => value + 1)} />}
    {attachOpen && <div className="flow-modal" role="dialog" aria-modal="true" aria-label="자료 첨부하기" onClick={event => { if (event.target === event.currentTarget) setAttachOpen(false) }}>
      <div className="flow-modal-card flow-sources-modal">
        <button type="button" className="flow-icon flow-modal-close" aria-label="자료 첨부 닫기" onClick={() => setAttachOpen(false)}><Icon name="close" size={18} /></button>
        <h2>자료 첨부하기</h2>
        <p>공고문 PDF를 연결하거나 문서 주소·원문을 등록하면 자재 카드가 자동으로 만들어집니다.</p>
        <Sources projectId={project.id} items={sources.data} onChange={() => { sources.reload(); onReload() }} />
      </div>
    </div>}
  </div>
}

function MaterialTile({ group, onClick }: { group: CardGroup; onClick: () => void }) {
  const image = useCardImage(group.primary.id)
  return <button type="button" className="flow-tile" onClick={onClick} aria-label={`${group.item} 상세 보기`}>
    <span className="flow-tile-media">
      {image.url ? <img src={image.url} alt={`${group.item} 카드 이미지`} loading="lazy" /> : <span className="flow-tile-placeholder"><Icon name={itemIcon(group.item)} size={34} /></span>}
    </span>
    <span className="flow-tile-body">
      <strong>{group.item}</strong>
      {group.rooms.length > 0 && <small>{group.rooms.join(' · ')}</small>}
    </span>
  </button>
}

function MaterialDetail({ group, basketIds, basketBusy, onToggleBasket, onClose, onReload, onImageSaved }: {
  group: CardGroup; basketIds: number[]; basketBusy: number | null;
  onToggleBasket: (id: number) => Promise<void>; onClose: () => void; onReload: () => void; onImageSaved: () => void
}) {
  const [zoom, setZoom] = useState(false)
  const [editId, setEditId] = useState<number | null>(null)
  const [notice, setNotice] = useState('')
  const image = useCardImage(group.primary.id)
  const primary = group.primary
  const inBasket = basketIds.includes(primary.id)
  const editItem = editId != null ? group.items.find(item => item.id === editId) || null : null
  const sourceLink = group.sourceLinks[0]
  const sourceLabel = primary.source_page ? `공고문 ${primary.source_page}쪽` : (sourceLink?.label || '미확인')
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape' && !zoom) onClose() }
    document.addEventListener('keydown', onKey)
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = previous }
  }, [onClose, zoom])
  async function saveEdit(form: MaterialFields) {
    if (!editItem) return
    await request(`materials/${editItem.id}`, payload('PUT', form))
    setEditId(null); setNotice('자재 정보를 저장했습니다.'); onReload()
  }
  return <div className="flow-modal" role="dialog" aria-modal="true" aria-label={`${group.item} 상세`} onClick={event => { if (event.target === event.currentTarget) onClose() }}>
    <div className="flow-modal-card">
      <button type="button" className="flow-icon flow-modal-close" aria-label="자재 상세 닫기" onClick={onClose}><Icon name="close" size={18} /></button>
      <div className="flow-detail-grid">
        <div className="flow-detail-media">
          <button type="button" className="flow-detail-image" onClick={() => setZoom(true)} aria-label={`${group.item} 이미지 크게 보기 · 이미지 고르기`}>
            {image.url ? <img src={image.url} alt={`${group.item} 이미지`} /> : <span className="flow-tile-placeholder"><Icon name={itemIcon(group.item)} size={46} /></span>}
            <span className="flow-detail-imagehint"><Icon name="search" size={12} />이미지 크게 보기</span>
          </button>
        </div>
        <div className="flow-detail-info">
          <span className="flow-kicker">자재 상세</span>
          <h2>{group.item}</h2>
          {group.rooms.length > 0 && <div className="flow-detail-rooms">{group.rooms.map(room => <span key={room}>{room}</span>)}</div>}
          {group.raw && <p className="flow-detail-summary">{group.raw}</p>}
          <dl className="flow-detail-data">
            <div><dt>브랜드</dt><dd>{group.brand || '미확인'}</dd></div>
            <div><dt>상품명</dt><dd>{group.product || '미확인'}</dd></div>
            <div><dt>규격</dt><dd>{group.spec || '미확인'}</dd></div>
            <div><dt>출처</dt><dd>{sourceLink?.href ? <a href={sourceLink.href} target="_blank" rel="noreferrer">{sourceLabel}</a> : sourceLabel}</dd></div>
          </dl>
          <button type="button" className={'flow-primary flow-add' + (inBasket ? ' is-added' : '')} aria-pressed={inBasket}
            disabled={basketBusy !== null} onClick={() => void onToggleBasket(primary.id)}>
            <Icon name={inBasket ? 'check' : 'bookmark'} size={17} />
            <span>{inBasket ? '담김 · 눌러서 빼기' : '담기'}</span>
            {basketBusy === primary.id && <small>처리 중…</small>}
          </button>
          {notice && <p className="flow-toast-inline" role="status">{notice}</p>}
          <details className="flow-detail-more">
            <summary>더보기 <span>원문 · 타입별 차이 · 구매 정보 · 수정</span></summary>
            <div className="flow-detail-more-body">
              <div className="mw-panel flow-mini-panel">
                {group.variants.length > 1 && <section>
                  <h3>타입별 차이</h3>
                  <ul className="flow-variant-list">{group.variants.map(variant => <li key={variant.key}>
                    <span className="mc-type">{variant.type === '공통' && variant.item.room ? variant.item.room : variant.type}</span>
                    <span>{[variant.brand, variant.product, variant.spec].filter(Boolean).join(' · ') || summarize(variant.raw, 80).summary || '내용 미확인'}</span>
                    <button type="button" className="flow-linkbtn" onClick={() => { setEditId(variant.item.id); setNotice('') }}>수정</button>
                  </li>)}</ul>
                </section>}
                {group.raw && <section><h3>원문</h3><p className="flow-original">{group.raw}</p></section>}
                <section>
                  <h3>수정</h3>
                  {editItem ? <MaterialForm key={editItem.id} initial={editItem} onSave={saveEdit} onCancel={() => setEditId(null)} submitTitle="수정 저장" />
                    : <div className="flow-edit-row">
                      <span>자재 정보를 고칠 수 있습니다.</span>
                      <button type="button" className="flow-btn" onClick={() => { setEditId(group.variants.length > 1 ? group.variants[0].item.id : primary.id); setNotice('') }}>
                        <Icon name="draft" size={14} />수정
                      </button>
                    </div>}
                </section>
                <section>
                  <h3>구매 정보</h3>
                  <PurchaseInfo item={primary} />
                </section>
              </div>
            </div>
          </details>
        </div>
      </div>
    </div>
    {zoom && <ImageLightbox materialId={primary.id} title={group.item} savedUrl={image.url} onClose={() => setZoom(false)} onSaved={() => { image.reload(); onImageSaved(); onReload() }} />}
  </div>
}
