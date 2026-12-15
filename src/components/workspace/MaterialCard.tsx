import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { api } from '../../lib/api'
import { Icon } from '../Icons'
import type { IconName } from '../Icons'
import { Info, documentHref, message, payload, safeUrl, unique } from './shared'
import type { RecordCard } from './shared'
import { PurchaseInfo } from './Purchase'

export type CardVariant = {
  key: string; type: string; label: string; brand: string; product: string; spec: string; raw: string; item: RecordCard
}
export type CardGroup = {
  key: string; projectId: string; item: string; items: RecordCard[]; primary: RecordCard;
  rooms: string[]; variants: CardVariant[]; brand: string; product: string; spec: string;
  raw: string; summary: string; long: boolean;
  note: string; status: string; image: string; imageStatus: string; sourceUrl: string;
  sourceLinks: { key: string; label: string; href: string }[];
}
type Candidate = { name: string; path: string; width: number; height: number }

const ITEM_ICONS: Record<string, IconName> = {
  타일: 'panels', 벽지: 'layers', '벽 마감': 'layers', 바닥재: 'panels', 강마루: 'panels', 마루: 'panels',
  도어: 'box', 창호: 'box', 주방가구: 'box', 상판: 'layers', 수전: 'draft', 도기: 'draft',
  세면기: 'draft', 싱크볼: 'draft', 조명: 'clock', 필름: 'layers', 도장: 'draft', 천장재: 'panels',
}
export function itemIcon(item: string): IconName {
  if (ITEM_ICONS[item]) return ITEM_ICONS[item]
  const found = Object.keys(ITEM_ICONS).find(key => item.includes(key))
  return found ? ITEM_ICONS[found] : 'box'
}
export function typeLabel(value: string) {
  const clean = String(value || '').trim()
  if (!clean) return '공통'
  const match = clean.match(/^0*(\d+)(?:\.\d+)?\s*([A-Za-z]+)?$/)
  if (!match) return clean
  return `${match[1]}${match[2] || ''}`
}
const confirmed = (value?: string | null) => {
  const text = (value || '').trim()
  return text && text !== '미확인' ? text : ''
}
export function summarize(text: string, max = 78) {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (clean.length <= max) return { summary: clean, long: false }
  const head = clean.slice(0, max)
  const cut = Math.max(head.lastIndexOf(' '), head.lastIndexOf(','), head.lastIndexOf('.'), head.lastIndexOf('·'))
  const base = cut > max * 0.5 ? head.slice(0, cut) : head
  return { summary: base.replace(/[\s,.;:·]+$/, '') + '…', long: true }
}
const rawTextOf = (item: RecordCard) => (item.option || '').trim()

export function groupMaterials(rows: RecordCard[]): CardGroup[] {
  const buckets = new Map<string, RecordCard[]>()
  for (const row of rows) {
    const key = `${row.project_id}|${row.item}`
    const list = buckets.get(key)
    if (list) list.push(row)
    else buckets.set(key, [row])
  }
  return [...buckets.entries()].map(([key, items]) => {
    const primary = items.find(item => item.source_page) || items[0]
    const rooms = unique(items.map(item => (item.room || '').trim()))
    const variants: CardVariant[] = []
    const seen = new Set<string>()
    for (const item of items) {
      const type = typeLabel(item.unit_type)
      const brand = confirmed(item.brand)
      const product = confirmed(item.product)
      const spec = confirmed(item.spec)
      const raw = rawTextOf(item)
      const short = [product, spec].filter(Boolean).join(' · ') || (raw ? summarize(raw, 46).summary : '')
      const variantKey = [type, brand, product, spec, raw].join('|')
      if (seen.has(variantKey)) continue
      seen.add(variantKey)
      variants.push({ key: variantKey, type, label: short || '내용 미확인', brand, product, spec, raw, item })
    }
    const brand = unique(items.map(item => confirmed(item.brand))).join(' / ')
    const product = unique(items.map(item => confirmed(item.product))).join(' / ')
    const spec = unique(items.map(item => confirmed(item.spec))).join(' / ')
    const raw = rawTextOf(primary) || items.map(rawTextOf).find(Boolean) || ''
    const summary = raw ? summarize(raw) : { summary: '', long: false }
    const note = items.map(item => (item.note || '').trim()).find(Boolean) || ''
    const status = items.map(item => item.status || '').find(Boolean) || ''
    const image = items.map(item => item.image || '').find(Boolean) || ''
    const imageStatus = items.map(item => item.image_status || '').find(Boolean) || ''
    const sourceUrl = items.map(item => item.source_url || '').find(Boolean) || ''
    const linkMap = new Map<string, { key: string; label: string; href: string }>()
    for (const item of items) {
      const page = item.source_page ?? 0
      const kind = item.source_kind
      const value = item.source_value
      const href = kind && value ? documentHref(kind, value, page) : safeUrl(item.source || '')
      const pageLabel = page ? `문서 ${page}쪽` : ''
      const label = pageLabel || confirmed(item.source) || ''
      if (!label) continue
      const linkKey = href || label
      if (!linkMap.has(linkKey)) linkMap.set(linkKey, { key: linkKey, label, href })
    }
    if (sourceUrl && safeUrl(sourceUrl)) linkMap.set(sourceUrl, { key: sourceUrl, label: '원문 URL', href: sourceUrl })
    return {
      key, projectId: items[0].project_id, item: items[0].item, items, primary, rooms, variants,
      brand, product, spec, raw, summary: summary.summary, long: summary.long,
      note, status, image, imageStatus, sourceUrl, sourceLinks: [...linkMap.values()],
    }
  })
}

const uploadUrl = (path: string) => `${import.meta.env.BASE_URL}uploads/${path}`

export function useCardImage(materialId: number) {
  const [path, setPath] = useState<string | null>(null)
  const [version, setVersion] = useState(0)
  useEffect(() => {
    let active = true
    api(`material-cards/${materialId}/image`).then(res => res.ok ? res.json() : null)
      .then(data => { if (active) setPath(data?.path || null) }).catch(() => {})
    return () => { active = false }
  }, [materialId, version])
  return { url: path ? uploadUrl(path) : '', reload: () => setVersion(value => value + 1) }
}

export function ImageLightbox({ materialId, title, savedUrl, onClose, onSaved, simple = false }: {
  materialId: number; title: string; savedUrl: string; onClose: () => void; onSaved: () => void; simple?: boolean
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [info, setInfo] = useState<{ page: number | null; candidates: Candidate[]; message: string } | null>(null)
  const [pick, setPick] = useState('')
  const [saved, setSaved] = useState(savedUrl)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  useEffect(() => {
    const element = dialog.current
    if (element && !element.open) element.showModal()
    return () => { if (element?.open) element.close() }
  }, [])
  useEffect(() => {
    if (simple) { setInfo({ page: null, candidates: [], message: '' }); return }
    let active = true
    api(`material-cards/${materialId}/candidates`).then(res => res.json()).then(data => {
      if (!active) return
      setInfo(data)
      if (data.candidates?.[0]) setPick(data.candidates[0].name)
    }).catch(() => { if (active) setInfo({ page: null, candidates: [], message: '이미지 후보를 불러오지 못했습니다.' }) })
    return () => { active = false }
  }, [materialId, simple])
  const picked = info?.candidates.find(candidate => candidate.name === pick)
  const big = picked ? uploadUrl(picked.path) : saved
  async function save() {
    if (!picked) return
    setBusy('save'); setError(''); setNotice('')
    try {
      const res = await api(`material-cards/${materialId}/image`, payload('PUT', { candidate: picked.name }))
      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        throw new Error(typeof body.detail === 'string' ? body.detail : '카드 이미지를 저장하지 못했습니다.')
      }
      const data = await res.json()
      setSaved(uploadUrl(data.path)); onSaved(); setNotice('카드 이미지로 저장했습니다.')
    } catch (err) { setError(message(err)) } finally { setBusy('') }
  }
  async function clear() {
    setBusy('clear'); setError(''); setNotice('')
    try {
      const res = await api(`material-cards/${materialId}/image`, { method: 'DELETE' })
      if (!res.ok) throw new Error('카드 이미지를 해제하지 못했습니다.')
      setSaved(''); onSaved(); setNotice('카드 이미지를 해제했습니다.')
    } catch (err) { setError(message(err)) } finally { setBusy('') }
  }
  return <dialog ref={dialog} className="mc-lightbox" aria-label={`${title} 이미지`} onCancel={event => { event.preventDefault(); onClose() }}>
    <header>
      <div>
        <span className="mw-eyebrow">카드 이미지</span>
        <h3>{title}</h3>
        {simple ? <p className="mw-hint">PDF에서 추출한 이미지입니다.</p> : info?.page ? <p className="mw-hint">공고문 {info.page}쪽에서 추출한 이미지 후보입니다. 마음에 드는 이미지를 골라 카드에 저장하세요.</p> : null}
      </div>
      <button type="button" className="mw-btn mw-square" aria-label="이미지 닫기" onClick={onClose}><Icon name="close" size={18} /></button>
    </header>
    <div className="mc-lightbox-body">
      <Info error>{error}</Info>
      <Info>{notice}</Info>
      {!info ? <p className="mw-hint">이미지를 불러오는 중…</p> : <>
        <div className="mc-lightbox-view">
          {big ? <img src={big} alt={`${title} 이미지`} /> : <span className="mc-placeholder"><Icon name={itemIcon(title)} size={46} /></span>}
        </div>
        {info.candidates.length > 0 ? <>
          <div className="mc-candidate-row" role="group" aria-label="이미지 후보">
            {info.candidates.map(candidate => <button key={candidate.name} type="button" className={'mc-candidate ' + (pick === candidate.name ? 'is-picked' : '')}
              aria-pressed={pick === candidate.name} onClick={() => setPick(candidate.name)}>
              <img src={uploadUrl(candidate.path)} alt="이미지 후보" loading="lazy" />
              <span>{candidate.name === 'page.png' ? `공고문 ${info.page}쪽 전체` : `공고문 ${info.page}쪽 이미지`}</span>
            </button>)}
          </div>
          <div className="mc-lightbox-actions">
            <button type="button" className="mw-btn mw-primary" disabled={busy !== '' || !picked} onClick={() => void save()}>
              <Icon name="check" size={15} />{busy === 'save' ? '저장 중…' : '이 이미지를 카드에 저장'}
            </button>
            {saved && <button type="button" className="mw-btn" disabled={busy !== ''} onClick={() => void clear()}>{busy === 'clear' ? '해제 중…' : '카드 이미지 해제'}</button>}
          </div>
        </> : (!simple && <p className="mw-hint">{info.message || '이 자재에는 이미지 후보가 없습니다.'}</p>)}
      </>}
    </div>
  </dialog>
}

const statusLabel: Record<string, string> = { normal: '정상', spec: '사양만', estimated: '추정' }

export function MaterialCard({ group, projectName, onEdit, onErrorReport, actions }: {
  group: CardGroup; projectName?: string; onEdit?: (item: RecordCard) => void;
  onErrorReport?: (item: RecordCard) => void; actions?: ReactNode
}) {
  const [zoom, setZoom] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const image = useCardImage(group.primary.id)
  const imageUrl = image.url || (group.image ? uploadUrl(group.image) : '')
  const hasInfo = Boolean(group.brand || group.product || group.spec)
  return <article className="mc-card">
    <button type="button" className="mc-media" onClick={() => setZoom(true)} aria-label={`${group.item} 이미지 크게 보기`}>
      {imageUrl
        ? <img src={imageUrl} alt={`${group.item} 카드 이미지`} loading="lazy" />
        : <span className="mc-placeholder"><Icon name={itemIcon(group.item)} size={36} /></span>}
      <span className="mc-media-hint"><Icon name="search" size={12} />{group.imageStatus === 'candidate' ? '이미지 후보' : '이미지'}</span>
    </button>
    <div className="mc-body">
      <div className="mc-title-row">
        <h3>{group.item}</h3>
        {group.rooms.map(room => <span key={room} className="mc-room">{room}</span>)}
        {group.status && <span className={'mc-status is-' + group.status}>{statusLabel[group.status] || group.status}</span>}
        {!hasInfo && <span className="mc-badge">정보 부족</span>}
      </div>
      {group.summary && <div className="mc-summary">
        <p>{expanded ? group.raw : group.summary}</p>
        {group.long && <button type="button" className="mc-link" onClick={() => setExpanded(value => !value)}>{expanded ? '원문 접기' : '원문 보기'}</button>}
      </div>}
      {hasInfo && <dl className="mc-data">
        {group.brand && <><dt>브랜드</dt><dd>{group.brand}</dd></>}
        {group.product && <><dt>모델명</dt><dd>{group.product}</dd></>}
        {group.spec && <><dt>규격</dt><dd>{group.spec}</dd></>}
        {group.note && <><dt>비고</dt><dd>{group.note}</dd></>}
      </dl>}
      {group.variants.length > 1 && <div className="mc-variants">
        <span className="mc-variants-title">타입별 차이</span>
        <ul>{group.variants.map(variant => <li key={variant.key}>
          <span className="mc-type">{variant.type === '공통' && variant.item.room ? variant.item.room : variant.type}</span>
          <span>{[variant.brand, variant.product, variant.spec].filter(Boolean).join(' · ') || summarize(variant.raw, 60).summary || '내용 미확인'}</span>
        </li>)}</ul>
      </div>}
      {(group.sourceLinks.length > 0 || projectName) && <div className="mc-meta">
        {projectName && <span className="mc-project"><Icon name="buildings" size={13} />{projectName}</span>}
        {group.sourceLinks.map(link => link.href
          ? <a key={link.key} className="mc-source-link" href={link.href} target="_blank" rel="noreferrer">{link.label}</a>
          : <span key={link.key} className="mc-source-link">{link.label}</span>)}
      </div>}
      <details className="mc-more">
        <summary>더보기</summary>
        <div className="mc-more-body">
          {onEdit && <div className="mc-more-actions">
            {group.variants.map(variant => <button key={variant.key} type="button" className="mw-btn" onClick={() => onEdit(variant.item)}>
              <Icon name="draft" size={14} />{group.variants.length > 1 ? `${variant.type === '공통' && variant.item.room ? variant.item.room : variant.type} 수정` : '수정'}
            </button>)}
          </div>}
          {actions && <div className="mc-more-actions">{actions}</div>}
          {onErrorReport && group.status && <div className="mc-more-actions">
            <button type="button" className="mw-btn mw-danger" onClick={() => onErrorReport(group.primary)}>
              <Icon name="info" size={14} />오류 신고 · 삭제</button>
          </div>}
          <PurchaseInfo item={group.primary} />
        </div>
      </details>
    </div>
    {zoom && <ImageLightbox materialId={group.primary.id} title={group.item} savedUrl={imageUrl} onClose={() => setZoom(false)} onSaved={image.reload} simple={Boolean(group.status)} />}
  </article>
}
