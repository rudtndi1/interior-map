import { useEffect, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { api } from '../../lib/api'
import type { Project } from '../../types'
import { Icon } from '../Icons'
import type { IconName } from '../Icons'

export type MaterialFields = {
  unit_type: string; room: string; item: string; brand: string; product: string; spec: string;
  option: string; source: string; verified_date: string; source_id: number | null;
}
export type RecordCard = MaterialFields & {
  id: number; project_id: string; example: number; source_page?: number | null;
  source_kind?: 'managed' | 'url' | 'text' | null; source_value?: string | null;
  note?: string; image?: string; status?: 'normal' | 'spec' | 'estimated' | '';
  source_url?: string; image_status?: string; manual?: number; row_key?: string;
}
export type Source = { id: number; project_id: string; title: string; kind: 'managed' | 'url' | 'text'; value: string; created_at: string; pending_count?: number }
export type Managed = { path: string; format: string; size: number }
export type Review = { id: number; project_id: string; source_id: number; page: number; raw_line: string; excerpt: string; room_guess: string; item_guess: string; source_title: string; source_kind: Source['kind']; source_value: string }
export type Page = 'materials' | 'compare' | 'draft' | 'review'
export const blank: MaterialFields = { unit_type: '', room: '', item: '', brand: '', product: '', spec: '', option: '', source: '', verified_date: '', source_id: null }
export const shown = (value?: string | null) => value?.trim() || '미확인'
export const isDemo = (item: RecordCard) => Boolean(item.example || item.project_id.startsWith('demo-id-'))
export const labelProject = (items: Project[], id: string) => items.find(project => project.id === id)?.name || (id.startsWith('demo-id-') ? `예시 단지 ${id.slice(8)}` : `단지 ${id}`)
export const unique = (values: string[]) => [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ko', { numeric: true }))
export const normalized = (value: string) => value.trim().toLocaleLowerCase('ko').replace(/\s+/g, ' ')
export const payload = (method: string, data: unknown): RequestInit => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
export const message = (err: unknown) => err instanceof Error ? err.message : '처리하지 못했습니다. 잠시 후 다시 시도해 주세요.'
export const safeUrl = (link: string) => { try { const url = new URL(link); return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : '' } catch { return '' } }
export function documentHref(kind: Source['kind'], value: string, page = 0) {
  if (kind === 'managed' && value && value.split('/').every(part => part && part !== '..' && part !== '.')) {
    return `${import.meta.env.BASE_URL}uploads/${value.split('/').map(encodeURIComponent).join('/')}${page ? `#page=${page}` : ''}`
  }
  return kind === 'url' ? safeUrl(value) : ''
}
async function response(path: string, init?: RequestInit) {
  const res = await api(path, init)
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    throw new Error(typeof body.detail === 'string' ? body.detail : res.status === 422 ? '입력한 값과 글자 수를 확인해 주세요.' : '저장소에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.')
  }
  return res
}
export async function request<T>(path: string, init?: RequestInit): Promise<T> { return (await response(path, init)).json() }
export async function download(path: string, filename: string, projects: Project[], ids: number[] = []) {
  const res = await response(path, payload('POST', { ids, project_names: Object.fromEntries(projects.map(p => [p.id, p.name])) }))
  const link = document.createElement('a')
  link.href = URL.createObjectURL(await res.blob()); link.download = filename
  document.body.append(link); link.click(); link.remove()
  window.setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}
export function BlockHead({ icon, eyebrow, title, detail, actions }: { icon?: IconName; eyebrow?: string; title: string; detail?: string; actions?: ReactNode }) {
  return <div className="mw-block-head"><div className="mw-head-main">
    {icon && <span className="mw-head-icon"><Icon name={icon} size={18} /></span>}
    <div>{eyebrow && <span className="mw-eyebrow">{eyebrow}</span>}<h2>{title}</h2>{detail && <p>{detail}</p>}</div>
  </div>{actions && <div className="mw-actions">{actions}</div>}</div>
}
export function Info({ children, error = false }: { children?: ReactNode; error?: boolean }) {
  return children ? <p className={`mw-info ${error ? 'mw-error' : ''}`} role={error ? 'alert' : 'status'}><Icon name={error ? 'info' : 'check'} size={16} />{children}</p> : null
}
export function Empty({ icon = 'box', title, detail }: { icon?: IconName; title: string; detail?: string }) {
  return <div className="mw-empty"><span className="mw-empty-icon"><Icon name={icon} size={23} /></span><strong>{title}</strong>{detail && <p>{detail}</p>}</div>
}
export function Tabs<T extends string>({ options, value, onChange, label }: { options: { key: T; label: string; count?: number }[]; value: T; onChange: (next: T) => void; label: string }) {
  return <div className="mw-tabs" role="group" aria-label={label}>{options.map(tab => <button key={tab.key} type="button" aria-pressed={value === tab.key} className={tab.key === value ? 'is-selected' : ''} onClick={() => onChange(tab.key)}>{tab.label}{tab.count !== undefined && <span className="mw-count">{tab.count}</span>}</button>)}</div>
}
const entries: { key: Exclude<keyof MaterialFields, 'source_id'>; label: string; max: number; required?: boolean; placeholder?: string }[] = [
  { key: 'unit_type', label: '주택형', max: 100, required: true, placeholder: '예: 84A 또는 공통' }, { key: 'room', label: '공간', max: 100, required: true, placeholder: '예: 주방' },
  { key: 'item', label: '품목', max: 150, required: true, placeholder: '예: 상판' }, { key: 'brand', label: '브랜드', max: 150 }, { key: 'product', label: '상품명', max: 200 },
  { key: 'spec', label: '규격', max: 500 }, { key: 'option', label: '옵션', max: 500 },
  { key: 'source', label: '출처', max: 1000, placeholder: '문서명, 원문 주소 또는 쪽수' }, { key: 'verified_date', label: '확인일', max: 10 },
]
export function MaterialForm({ initial, sources, onSave, onCancel, submitTitle = '자재 저장' }: { initial: MaterialFields; sources?: Source[]; onSave: (value: MaterialFields) => Promise<void>; onCancel?: () => void; submitTitle?: string }) {
  const [form, setForm] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function save(event: FormEvent) {
    event.preventDefault(); setError('')
    if (entries.some(entry => entry.required && !form[entry.key].trim())) { setError('주택형, 공간, 품목은 공백이 아닌 값으로 입력해 주세요.'); return }
    setBusy(true)
    try { await onSave(form) } catch (err) { setError(message(err)) } finally { setBusy(false) }
  }
  return <form className="mw-form" onSubmit={save}><fieldset disabled={busy}>
    <div className="mw-form-grid">{entries.map(({ key, label, max, required, placeholder }) => <label className={key === 'source' ? 'mw-span' : ''} key={key}>{label}{required && <span className="mw-required"> *</span>}
      <input value={form[key]} type={key === 'verified_date' ? 'date' : 'text'} onChange={e => setForm({ ...form, [key]: e.target.value })} maxLength={max} required={required} placeholder={placeholder ?? '미확인'} />
    </label>)}
    {sources && <label>연결 문서<select value={form.source_id ?? ''} onChange={e => setForm({ ...form, source_id: e.target.value ? Number(e.target.value) : null })}>
      <option value="">연결 안 함</option>{sources.map(s => <option key={s.id} value={s.id}>{s.title}</option>)}
    </select></label>}
    </div><Info error>{error}</Info><div className="mw-actions mw-form-actions">{onCancel && <button type="button" className="mw-btn" onClick={onCancel}>취소</button>}<button className="mw-btn mw-primary" type="submit"><Icon name="check" size={16} />{busy ? '저장 중…' : submitTitle}</button></div>
  </fieldset></form>
}
export function Card({ item, project, actions, source, footer }: { item: RecordCard; project?: string; actions?: ReactNode; source?: Source; footer?: ReactNode }) {
  const href = source ? documentHref(source.kind, source.value, item.source_page ?? 0) : safeUrl(item.source)
  return <article className="mw-card"><div className="mw-card-top"><span className="mw-eyebrow">{item.room} / {item.unit_type}</span>{isDemo(item) && <span className="mw-tag mw-tag-demo">예시</span>}</div>
    <h3>{item.item}</h3>{project && <p className="mw-card-project"><Icon name="buildings" size={14} />{project}</p>}
    <dl className="mw-card-data"><dt>브랜드</dt><dd>{shown(item.brand)}</dd><dt>상품명</dt><dd>{shown(item.product)}</dd><dt>규격</dt><dd>{shown(item.spec)}</dd><dt>옵션</dt><dd>{shown(item.option)}</dd><dt>출처</dt><dd>{href ? <a href={href} target="_blank" rel="noreferrer">{item.source || source?.title || '원문 보기'}</a> : shown(item.source)}</dd><dt>확인일</dt><dd>{shown(item.verified_date)}</dd></dl>
    {footer}
    {actions && <div className="mw-card-actions">{actions}</div>}
  </article>
}
export function useRead<T>(path: string | null, empty: T) {
  const [data, setData] = useState<T>(empty)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(Boolean(path))
  const [version, setVersion] = useState(0)
  useEffect(() => {
    if (!path) { setBusy(false); return }
    const abort = new AbortController(); setBusy(true); setError('')
    request<T>(path, { signal: abort.signal }).then(value => { if (!abort.signal.aborted) setData(value) })
      .catch(err => { if (!abort.signal.aborted) setError(message(err)) })
      .finally(() => { if (!abort.signal.aborted) setBusy(false) })
    return () => abort.abort()
  }, [path, version])
  return { data, setData, error, busy, reload: () => setVersion(n => n + 1) }
}
