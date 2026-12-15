import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { api } from '../../lib/api'
import type { Project } from '../../types'
import { Icon } from '../Icons'
import { BlockHead, Empty, Info, labelProject, message, payload, request, safeUrl, shown, useRead } from './shared'
import type { RecordCard } from './shared'

type Supplier = {
  id: number; brand_key: string; brand: string; name: string; category: string; address: string;
  phone: string; homepage: string; lat: number | null; lng: number | null; place_url: string;
  confirmed: boolean; suggested_category: string
}
type PurchaseInfoFields = { manager: string; contact: string; unit_price: string; moq: string; lead_time: string; payment: string }
type PurchaseData = {
  material_id: number; brand: string; brand_known: boolean; confirmed: Supplier | null;
  candidates: Supplier[]; info: PurchaseInfoFields; request: { quantity: string; created_at: string } | null;
  search_error: string; message: string
}
type RequestRow = {
  material_id: number; quantity: string; created_at: string; project_id: string; unit_type: string; room: string;
  item: string; brand: string; product: string; spec: string; option: string;
  supplier_name: string; supplier_category: string; address: string; phone: string; homepage: string;
  manager: string; contact: string; unit_price: string; moq: string; lead_time: string; payment: string
}

const categories = ['본사', '공장', '대리점', '납품업체']
const emptyInfo: PurchaseInfoFields = { manager: '', contact: '', unit_price: '', moq: '', lead_time: '', payment: '' }
const infoFields: { key: keyof PurchaseInfoFields; label: string; placeholder: string; max: number }[] = [
  { key: 'manager', label: '담당자', placeholder: '예: 김담당', max: 100 },
  { key: 'contact', label: '연락처', placeholder: '예: 010-0000-0000', max: 100 },
  { key: 'unit_price', label: '단가', placeholder: '예: 1㎡당 45,000원', max: 100 },
  { key: 'moq', label: '최소주문수량', placeholder: '예: 100㎡', max: 100 },
  { key: 'lead_time', label: '납기', placeholder: '예: 발주 후 7일', max: 100 },
  { key: 'payment', label: '결제조건', placeholder: '예: 납품 후 30일 현금', max: 200 },
]

type KakaoRoadview = {
  maps: {
    load: (callback: () => void) => void
    LatLng: new (lat: number, lng: number) => object
    RoadviewClient: new () => { getNearestPanoId: (position: object, radius: number, callback: (panoId: number | null) => void) => void }
  }
}
let roadviewLoader: Promise<KakaoRoadview> | null = null
function loadRoadviewSdk() {
  const existing = (window as unknown as { kakao?: KakaoRoadview }).kakao
  if (existing?.maps?.RoadviewClient) return Promise.resolve(existing)
  if (roadviewLoader) return roadviewLoader
  roadviewLoader = (async () => {
    const res = await api('map/client-config')
    if (!res.ok) throw new Error()
    const { clientKey } = await res.json()
    if (!clientKey) throw new Error()
    return new Promise<KakaoRoadview>((resolve, reject) => {
      const script = document.createElement('script')
      script.src = 'https://dapi.kakao.com/v2/maps/sdk.js?autoload=false&appkey=' + encodeURIComponent(clientKey)
      const timer = window.setTimeout(() => { script.remove(); reject(new Error()) }, 8000)
      script.onload = () => {
        const sdk = (window as unknown as { kakao?: KakaoRoadview }).kakao
        if (!sdk?.maps) { window.clearTimeout(timer); reject(new Error()); return }
        sdk.maps.load(() => { window.clearTimeout(timer); resolve(sdk) })
      }
      script.onerror = () => { window.clearTimeout(timer); script.remove(); reject(new Error()) }
      document.head.append(script)
    })
  })().catch(error => { roadviewLoader = null; throw error })
  return roadviewLoader
}

function RoadviewButton({ lat, lng }: { lat: number | null; lng: number | null }) {
  const [state, setState] = useState<'loading' | 'ok' | 'none' | 'unknown'>(lat != null && lng != null ? 'loading' : 'none')
  useEffect(() => {
    if (lat == null || lng == null) { setState('none'); return }
    let cancelled = false
    setState('loading')
    const timer = window.setTimeout(() => { if (!cancelled) setState(current => current === 'loading' ? 'unknown' : current) }, 9000)
    loadRoadviewSdk().then(sdk => {
      if (cancelled) return
      try {
        const client = new sdk.maps.RoadviewClient()
        client.getNearestPanoId(new sdk.maps.LatLng(lat, lng), 50, panoId => {
          if (cancelled) return
          window.clearTimeout(timer)
          setState(panoId ? 'ok' : 'none')
        })
      } catch { window.clearTimeout(timer); if (!cancelled) setState('unknown') }
    }).catch(() => { window.clearTimeout(timer); if (!cancelled) setState('unknown') })
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [lat, lng])
  if (state === 'loading') return <span className="mw-hint">로드뷰 확인 중…</span>
  if (state === 'ok' && lat != null && lng != null) return <a className="mw-btn" href={`https://map.kakao.com/link/roadview/${lat},${lng}`} target="_blank" rel="noreferrer"><Icon name="map" size={15} />로드뷰</a>
  if (state === 'none') return <span className="mw-hint">로드뷰 없음</span>
  return <span className="mw-hint">로드뷰 확인 불가</span>
}

function SupplierLinks({ supplier }: { supplier: Supplier }) {
  const hasCoords = typeof supplier.lat === 'number' && typeof supplier.lng === 'number'
  const place = safeUrl(supplier.place_url)
  const mapHref = hasCoords ? `https://map.kakao.com/link/map/${encodeURIComponent(supplier.name)},${supplier.lat},${supplier.lng}` : place
  const route = hasCoords ? `https://map.kakao.com/link/to/${encodeURIComponent(supplier.name)},${supplier.lat},${supplier.lng}` : ''
  return <div className="mw-supplier-links">
    {mapHref ? <><a className="mw-btn" href={mapHref} target="_blank" rel="noreferrer"><Icon name="map" size={15} />지도</a>
      <RoadviewButton lat={supplier.lat} lng={supplier.lng} />
      {route && <a className="mw-btn" href={route} target="_blank" rel="noreferrer"><Icon name="pin" size={15} />길찾기</a>}</>
      : <span className="mw-hint">지도 위치 정보 없음</span>}
  </div>
}

function SupplierFacts({ supplier }: { supplier: Supplier }) {
  const homepage = safeUrl(supplier.homepage)
  return <dl className="mw-card-data">
    <dt>주소</dt><dd>{shown(supplier.address)}</dd>
    <dt>전화번호</dt><dd>{supplier.phone || '미확인'}</dd>
    <dt>홈페이지</dt><dd>{homepage ? <a href={homepage} target="_blank" rel="noreferrer">{supplier.homepage}</a> : shown(supplier.homepage)}</dd>
  </dl>
}

export function PurchaseInfo({ item }: { item: RecordCard }) {
  const [open, setOpen] = useState(false)
  const [data, setData] = useState<PurchaseData | null>(null)
  const [info, setInfo] = useState<PurchaseInfoFields>(emptyInfo)
  const [choice, setChoice] = useState<Record<number, string>>({})
  const [quantity, setQuantity] = useState('')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  function apply(next: PurchaseData) {
    setData(next); setInfo(next.info); setQuantity(next.request?.quantity || '')
    setChoice(current => {
      const map = { ...current }
      for (const candidate of next.candidates) if (!map[candidate.id]) map[candidate.id] = candidate.suggested_category || '납품업체'
      return map
    })
  }
  useEffect(() => {
    if (!open || data) return
    let active = true
    request<PurchaseData>(`purchase/${item.id}`).then(next => { if (active) apply(next) })
      .catch(err => { if (active) setError(message(err)) })
    return () => { active = false }
  }, [open, data, item.id])

  async function loadData() {
    apply(await request<PurchaseData>(`purchase/${item.id}`))
  }
  async function act(key: string, work: () => Promise<unknown>, done: string) {
    setBusy(key); setError(''); setNotice('')
    try {
      await work()
      await loadData()
      setNotice(done)
      window.dispatchEvent(new Event('purchase-requests-changed'))
    } catch (err) { setError(message(err)) } finally { setBusy('') }
  }
  function saveRequest(event: FormEvent) {
    event.preventDefault()
    if (!quantity.trim()) { setError('구매요청 수량을 입력해 주세요.'); return }
    void act('request', () => request(`purchase-requests/${item.id}`, payload('PUT', { quantity: quantity.trim() })), '구매요청 목록에 담았습니다.')
  }

  return <details className="mw-purchase" onToggle={event => { if ((event.currentTarget as HTMLDetailsElement).open) setOpen(true) }}>
    <summary>구매 정보</summary>
    {open && <div className="mw-purchase-body">
      <Info error>{error}</Info>
      <Info>{notice}</Info>
      {!data ? <p className="mw-hint">{error ? '' : '구매 정보를 불러오는 중…'}</p> : <>
        <p className="mw-purchase-brand"><span className="mw-eyebrow">브랜드·제조사</span><strong>{data.brand}</strong></p>
        {!data.brand_known
          ? <p className="mw-notice"><Icon name="info" size={16} /><span>{data.message}</span></p>
          : <>
            {data.confirmed
              ? <div className="mw-supplier is-confirmed">
                <div className="mw-supplier-head"><span className="mw-tag">{data.confirmed.category || '구분 미확인'}</span><strong>{data.confirmed.name}</strong><span className="mw-tag mw-tag-ok">확정 업체</span></div>
                <SupplierFacts supplier={data.confirmed} />
                <SupplierLinks supplier={data.confirmed} />
                <p className="mw-hint">같은 제조사 자재에 자동 적용됩니다.</p>
              </div>
              : <p className="mw-hint">아직 확인한 업체가 없습니다. 아래 ‘미확인 후보’ 중 하나를 확인해 확정해 주세요.</p>}
            <div className="mw-candidates">
              <div className="mw-candidates-head">
                <strong>미확인 후보 {data.candidates.length}건</strong>
                <button type="button" className="mw-btn" disabled={busy !== ''} onClick={() => void act('search', () => request(`purchase/${item.id}/search`, { method: 'POST' }), '업체 후보를 다시 검색했습니다.')}><Icon name="reset" size={14} />{busy === 'search' ? '검색 중…' : '카카오에서 다시 검색'}</button>
              </div>
              {data.search_error && <Info error>{data.search_error}</Info>}
              {data.candidates.map(candidate => <div className="mw-supplier" key={candidate.id}>
                <div className="mw-supplier-head"><strong>{candidate.name}</strong><span className="mw-tag mw-tag-demo">미확인 후보</span></div>
                <SupplierFacts supplier={candidate} />
                <div className="mw-candidate-actions">
                  <label>구분<select value={choice[candidate.id] ?? candidate.suggested_category} onChange={event => setChoice({ ...choice, [candidate.id]: event.target.value })}>
                    {categories.map(category => <option key={category}>{category}</option>)}
                  </select></label>
                  <button type="button" className="mw-btn mw-primary" disabled={busy !== ''} onClick={() => void act(`confirm-${candidate.id}`, () => request(`purchase/${item.id}/confirm`, payload('POST', { supplier_id: candidate.id, category: choice[candidate.id] ?? candidate.suggested_category })), '업체를 확정했습니다. 같은 제조사 자재에 자동 적용됩니다.')}><Icon name="check" size={15} />{busy === `confirm-${candidate.id}` ? '저장 중…' : '이 업체로 확정'}</button>
                </div>
              </div>)}
            </div>
          </>}
        <form className="mw-purchase-form" onSubmit={event => { event.preventDefault(); void act('info', () => request(`purchase/${item.id}`, payload('PUT', info)), '구매 정보를 저장했습니다.') }}>
          <strong className="mw-purchase-sub">직접 입력</strong>
          <div className="mw-form-grid">{infoFields.map(field => <label key={field.key}>{field.label}
            <input value={info[field.key]} maxLength={field.max} placeholder={field.placeholder} onChange={event => setInfo({ ...info, [field.key]: event.target.value })} />
          </label>)}</div>
          <p className="mw-hint">담당자 정보와 단가는 AI 초안에 보내지 않고, 구매요청 엑셀에만 포함됩니다.</p>
          <div className="mw-actions"><button className="mw-btn mw-primary" type="submit" disabled={busy === 'info'}><Icon name="check" size={15} />{busy === 'info' ? '저장 중…' : '구매 정보 저장'}</button></div>
        </form>
        <form className="mw-purchase-form" onSubmit={saveRequest}>
          <strong className="mw-purchase-sub">구매요청</strong>
          <div className="mw-request-row">
            <label>수량<input value={quantity} maxLength={50} placeholder="예: 10세트" onChange={event => setQuantity(event.target.value)} /></label>
            <button className="mw-btn mw-primary" type="submit" disabled={busy === 'request'}><Icon name="list" size={15} />{data.request ? '수량 수정' : '구매요청 담기'}</button>
            {data.request && <button className="mw-btn" type="button" disabled={busy === 'request'} onClick={() => void act('request', () => request(`purchase-requests/${item.id}`, { method: 'DELETE' }), '구매요청에서 뺐습니다.')}>빼기</button>}
          </div>
          <p className="mw-hint">{data.request ? `구매요청 목록에 있음 · 수량 ${data.request.quantity}` : '구매요청 목록은 자재 라이브러리 아래에서 엑셀로 받을 수 있습니다.'}</p>
        </form>
      </>}
    </div>}
  </details>
}

export function PurchaseRequests({ projects }: { projects: Project[] }) {
  const data = useRead<RequestRow[]>('purchase-requests', [])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const { reload } = data
  useEffect(() => {
    const refresh = () => reload()
    window.addEventListener('purchase-requests-changed', refresh)
    return () => window.removeEventListener('purchase-requests-changed', refresh)
  }, [reload])
  async function exportFile() {
    setBusy(true); setError('')
    try {
      const res = await api('purchase-requests/export', payload('POST', { project_names: Object.fromEntries(projects.map(project => [project.id, project.name])) }))
      if (!res.ok) throw new Error('구매요청 엑셀을 만들지 못했습니다. 잠시 후 다시 시도해 주세요.')
      const link = document.createElement('a')
      link.href = URL.createObjectURL(await res.blob()); link.download = '구매요청-목록.xlsx'
      document.body.append(link); link.click(); link.remove()
      window.setTimeout(() => URL.revokeObjectURL(link.href), 1000)
    } catch (err) { setError(message(err)) } finally { setBusy(false) }
  }
  return <section className="mw-panel">
    <BlockHead title={`구매요청 목록 ${data.data.length}건`} eyebrow="PURCHASE REQUESTS" icon="list"
      detail="상품명·규격·수량과 업체 정보, 직접 입력한 담당자·단가를 함께 엑셀로 받을 수 있습니다."
      actions={<button className="mw-btn mw-primary" type="button" disabled={busy || data.busy || !data.data.length} onClick={() => void exportFile()}><Icon name="download" size={16} />{busy ? '만드는 중…' : '엑셀 다운로드'}</button>} />
    <Info error>{error || data.error}</Info>
    {data.busy ? <p className="mw-hint">구매요청 목록을 불러오는 중…</p>
      : data.data.length ? <div className="mw-table-wrap"><table className="mw-table">
        <thead><tr><th>상품명</th><th>규격</th><th>수량</th><th>단지·주택형</th><th>브랜드</th><th>업체 정보</th><th>직접 입력</th></tr></thead>
        <tbody>{data.data.map(row => <tr key={row.material_id}>
          <th scope="row">{row.item}{row.product ? ` · ${row.product}` : ''}</th>
          <td>{shown(row.spec)}</td>
          <td>{shown(row.quantity)}</td>
          <td>{labelProject(projects, row.project_id)} · {row.room}/{row.unit_type}</td>
          <td>{shown(row.brand)}</td>
          <td>{row.supplier_name ? <>{row.supplier_name} <span className="mw-tag">{row.supplier_category || '구분 미확인'}</span><br /><small>{[row.address, row.phone].filter(Boolean).join(' · ') || '연락처 미확인'}</small></> : '업체 미확정'}</td>
          <td><small>{[row.manager && `담당자 ${row.manager}`, row.contact && `연락처 ${row.contact}`, row.unit_price && `단가 ${row.unit_price}`, row.moq && `최소 ${row.moq}`, row.lead_time && `납기 ${row.lead_time}`, row.payment && `결제 ${row.payment}`].filter(Boolean).join(' · ') || '미입력'}</small></td>
        </tr>)}</tbody>
      </table></div>
        : <Empty icon="list" title="구매요청 목록이 비어 있습니다" detail="자재 카드의 구매 정보에서 수량을 입력해 담으면 여기에 모입니다." />}
  </section>
}
