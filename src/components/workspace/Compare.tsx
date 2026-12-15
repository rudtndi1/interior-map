import { useState } from 'react'
import type { Project } from '../../types'
import { Icon } from '../Icons'
import { BasketButton } from './Library'
import type { Basket } from './Library'
import { BlockHead, Card, Empty, Info, download, isDemo, labelProject, message, normalized, safeUrl, shown } from './shared'
import type { RecordCard } from './shared'

const fields = [['unit_type', '주택형'], ['room', '공간'], ['brand', '브랜드'], ['product', '상품명'], ['spec', '규격'], ['option', '옵션'], ['source', '출처'], ['verified_date', '확인일']] as const
export function Compare({ rows, projects, basket }: { rows: RecordCard[]; projects: Project[]; basket: Basket }) {
  const [item, setItem] = useState('')
  const [onlyBasket, setOnlyBasket] = useState(false)
  const [hideExamples, setHideExamples] = useState(false)
  const [selection, setSelection] = useState<string[]>([])
  const [error, setError] = useState('')
  const [exporting, setExporting] = useState<'compare' | 'basket' | null>(null)
  const saved = basket.ids.map(id => rows.find(row => row.id === id)).filter((row): row is RecordCard => Boolean(row))
  const base = (onlyBasket ? saved : rows).filter(row => !hideExamples || !isDemo(row))
  const items = new Map<string, { title: string; projects: Set<string> }>()
  base.forEach(row => { const key = normalized(row.item); if (!items.has(key)) items.set(key, { title: row.item, projects: new Set() }); items.get(key)?.projects.add(row.project_id) })
  const options = [...items.entries()].sort((a, b) => b[1].projects.size - a[1].projects.size || a[1].title.localeCompare(b[1].title, 'ko'))
  const itemKey = items.has(item) ? item : options[0]?.[0] ?? ''
  const matched = base.filter(row => normalized(row.item) === itemKey)
  const projectIds = [...new Set(matched.map(row => row.project_id))]
  const selectedProjects = selection.filter(id => projectIds.includes(id))
  const columns = selectedProjects.length ? selectedProjects : projectIds.slice(0, 3)
  const displayed = columns.map(id => matched.filter(row => row.project_id === id))
  async function exportRows(kind: 'compare' | 'basket') {
    setExporting(kind); setError('')
    try { await download('material-export', kind === 'compare' ? '마감재-품목-비교.xlsx' : '마감재-담은-자재.xlsx', projects, (kind === 'compare' ? displayed.flat() : saved).map(row => row.id)) }
    catch (err) { setError(message(err)) } finally { setExporting(null) }
  }
  return <div className="mw-stack"><Info error>{basket.error || error}</Info><Info>{basket.notice}</Info>
    <section className="mw-panel"><BlockHead title="단지별 동일 품목 비교" eyebrow="COMPARISON MATRIX" icon="compare" detail="한 품목을 선택하고, 같은 품목이 기록된 단지를 최대 6곳까지 나란히 확인합니다." actions={<button type="button" className="mw-btn mw-primary" onClick={() => void exportRows('compare')} disabled={!displayed.length || exporting !== null}><Icon name="download" size={16} />{exporting === 'compare' ? '다운로드 준비 중…' : '비교표 엑셀'}</button>} />
      <div className="mw-filter-grid mw-compare-choices"><label>비교할 품목<select value={itemKey} onChange={e => { setItem(e.target.value); setSelection([]) }} disabled={!options.length}>{!options.length && <option value="">품목 없음</option>}{options.map(([key, entry]) => <option key={key} value={key}>{entry.title} · {entry.projects.size}개 단지</option>)}</select></label>
        <label className="mw-checkbox"><input type="checkbox" checked={onlyBasket} onChange={e => { setOnlyBasket(e.target.checked); setSelection([]) }} />담은 자재만</label><label className="mw-checkbox"><input type="checkbox" checked={hideExamples} onChange={e => { setHideExamples(e.target.checked); setSelection([]) }} />예시 제외</label>
      </div>
      {projectIds.length > 0 && <fieldset className="mw-compare-projects"><legend>비교할 단지</legend>{projectIds.map(id => <label className="mw-checkbox" key={id}><input type="checkbox" checked={columns.includes(id)} disabled={(columns.length === 1 && columns.includes(id)) || (columns.length >= 6 && !columns.includes(id))} onChange={e => setSelection(e.target.checked ? [...columns, id] : columns.filter(key => key !== id))} />{labelProject(projects, id)}</label>)}</fieldset>}
      {displayed.length ? <div className="mw-table-wrap" tabIndex={0} aria-label="선택한 단지의 품목 비교표"><table className="mw-table mw-compare-table"><caption className="mw-sr-only">{items.get(itemKey)?.title} 비교 결과</caption><thead><tr><th scope="col">비교 항목</th>{displayed.map(group => <th scope="col" key={group[0].project_id}>{labelProject(projects, group[0].project_id)}{group.every(isDemo) && <span className="mw-tag mw-tag-demo">예시</span>}</th>)}</tr></thead><tbody>{fields.map(([key, title]) => <tr key={key}><th scope="row">{title}</th>{displayed.map(group => <td key={group[0].project_id}>{group.map(row => <div className="mw-compare-cell" key={row.id}>{group.length > 1 && <small>{row.unit_type} · {row.room}</small>}{key === 'source' && safeUrl(row.source) ? <a href={safeUrl(row.source)} target="_blank" rel="noreferrer">출처 열기</a> : shown(row[key])}</div>)}</td>)}</tr>)}<tr><th scope="row">선택</th>{displayed.map(group => <td key={group[0].project_id}>{group.map(row => <div className="mw-compare-cell" key={row.id}>{group.length > 1 && <small>{row.unit_type} · {row.room}</small>}<BasketButton item={row} basket={basket} /></div>)}</td>)}</tr></tbody></table></div> : <Empty icon="compare" title="비교할 자재가 없습니다" detail="자재 기록을 추가하거나 비교 조건을 바꿔 보세요." />}
    </section>
    <section className="mw-panel"><BlockHead title={`담은 자재 ${saved.length}건`} eyebrow="SELECTION BASKET" icon="bookmark" detail="선택한 자재는 저장되며 엑셀에 출처와 확인일이 함께 표시됩니다." actions={<button type="button" className="mw-btn" disabled={!saved.length || exporting !== null} onClick={() => void exportRows('basket')}><Icon name="download" size={16} />{exporting === 'basket' ? '다운로드 준비 중…' : '담은 자재 엑셀'}</button>} />
      {saved.length ? <div className="mw-card-grid">{saved.map(row => <Card key={row.id} item={row} project={labelProject(projects, row.project_id)} actions={<BasketButton item={row} basket={basket} />} />)}</div> : <Empty icon="bookmark" title="담긴 자재가 없습니다" detail="자재 카드나 비교표에서 참고할 자재를 담으세요." />}
    </section></div>
}
