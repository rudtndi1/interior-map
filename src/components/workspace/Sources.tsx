import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Icon } from '../Icons'
import { BlockHead, Empty, Info, Tabs, documentHref, message, payload, request } from './shared'
import type { Managed, Source } from './shared'
import { SourcePicker, fileName } from './SourcePicker'

const kinds = { managed: '등록 파일', url: '문서 링크', text: '붙여넣은 원문' }
const modes = [
  { key: 'managed', label: '서버 등록 파일' },
  { key: 'url', label: '문서 주소' },
  { key: 'text', label: '원문 붙여넣기' },
] as const
type Operation = { kind: 'file'; path: string } | { kind: 'save' } | { kind: 'extract'; id: number }
type Feedback = { text: string; error?: boolean; area: 'registration' | 'documents' }

export function Sources({ projectId, items, onChange }: { projectId: string; items: Source[]; onChange: () => void }) {
  const [kind, setKind] = useState<Source['kind']>('managed')
  const [title, setTitle] = useState('')
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState<Operation | null>(null)
  const [feedback, setFeedback] = useState<Feedback | null>(null)
  const [saved, setSaved] = useState<Source[]>([])
  const running = useRef(false)
  const itemIds = new Set(items.map(item => item.id))
  const documents = [...saved.filter(item => !itemIds.has(item.id)), ...items]
  const linkedPaths = new Set(documents.filter(item => item.kind === 'managed').map(item => item.value))

  async function run(operation: Operation, work: () => Promise<string>, failure: string) {
    if (running.current) return
    running.current = true
    setBusy(operation)
    setFeedback(null)
    const area = operation.kind === 'extract' ? 'documents' : 'registration'
    try {
      setFeedback({ area, text: await work() })
    } catch (err) {
      setFeedback({ area, text: `${failure} ${message(err)}`, error: true })
    } finally {
      running.current = false
      setBusy(null)
    }
  }

  function remember(source: Source) {
    setSaved(current => [source, ...current.filter(item => item.id !== source.id)])
    onChange()
  }

  function connect(file: Managed) {
    if (linkedPaths.has(file.path)) return
    const name = fileName(file.path)
    void run({ kind: 'file', path: file.path }, async () => {
      // Recheck saved links in case the drawer has not loaded them yet.
      const latest = await request<Source[]>(`material-sources?project_id=${encodeURIComponent(projectId)}`)
      const existing = latest.find(item => item.kind === 'managed' && item.value === file.path)
      if (existing) {
        remember(existing)
        return `‘${name}’은 이미 이 단지에 연결되어 있습니다.`
      }
      const source = await request<Source>('material-sources', payload('POST', {
        project_id: projectId, kind: 'managed', title: Array.from(name.trim()).slice(0, 200).join(''), value: file.path,
      }))
      remember(source)
      return `‘${name}’을 이 단지에 연결했습니다. 아래 ‘이 단지에 등록된 자료’에서 원본을 열 수 있습니다.`
    }, `‘${name}’을 연결하지 못했습니다.`)
  }

  function save(e: FormEvent) {
    e.preventDefault()
    if (kind === 'managed' || !title.trim() || !value.trim()) return
    void run({ kind: 'save' }, async () => {
      const source = await request<Source>('material-sources', payload('POST', { project_id: projectId, kind, title: title.trim(), value: value.trim() }))
      remember(source)
      setTitle('')
      setValue('')
      return '근거 자료를 등록했습니다. 자재를 입력할 때 출처로 선택할 수 있습니다.'
    }, '근거 자료를 등록하지 못했습니다.')
  }

  function extract(id: number) {
    void run({ kind: 'extract', id }, async () => {
      const result = await request<{ count: number; existing: boolean }>(`material-sources/${id}/extract`, { method: 'POST' })
      onChange()
      return result.existing
        ? `이 자료의 추출 기록 ${result.count}건이 이미 있습니다. ‘확인 대기’에서 검토 상태를 확인하세요.`
        : `후보 ${result.count}건을 ‘확인 대기’에 추가했습니다. 승인 전에는 자재 카드에 표시되지 않습니다.`
    }, '확인 후보를 추출하지 못했습니다.')
  }

  return <div className="mw-stack">
    <section className="mw-panel">
      <BlockHead title="근거 자료 등록" eyebrow="SOURCE LIBRARY" icon="book" detail="이 단지의 마감재를 확인할 때 참고할 파일, 문서 주소 또는 원문을 등록하세요." />
      <fieldset className="mw-source-modes" disabled={busy !== null}>
        <Tabs<Source['kind']> value={kind} label="근거 자료 등록 방식" options={[...modes]} onChange={next => {
          if (next === kind) return
          setKind(next)
          setValue('')
          setFeedback(null)
        }} />
      </fieldset>
      {feedback?.area === 'registration' && <Info error={feedback.error}>{feedback.text}</Info>}
      {kind === 'managed' ? (
        <SourcePicker linkedPaths={linkedPaths} pendingPath={busy?.kind === 'file' ? busy.path : null} disabled={busy !== null} onConnect={connect} />
      ) : (
        <form className="mw-form" onSubmit={save}>
          <fieldset disabled={busy !== null}>
            <div className="mw-form-grid mw-form-two">
              <label className="mw-span">문서 이름<span className="mw-required"> *</span><input required maxLength={200} value={title} onChange={e => setTitle(e.target.value)} placeholder="예: 주택형별 마감재 목록" /></label>
              {kind === 'url' ? (
                <label className="mw-span">문서 주소 <span className="mw-required">*</span><input required type="url" value={value} onChange={e => setValue(e.target.value)} placeholder="https://…" maxLength={3000} /></label>
              ) : (
                <label className="mw-span">문서에서 복사한 원문 <span className="mw-required">*</span><textarea required value={value} onChange={e => setValue(e.target.value)} rows={7} maxLength={50000} placeholder="마감재 목록을 붙여넣으세요. 개인정보나 매입원가는 제외해 주세요." /></label>
              )}
            </div>
            <div className="mw-actions mw-form-actions"><button type="submit" className="mw-btn mw-primary" disabled={!title.trim() || !value.trim()}><Icon name="link" size={16} />{busy?.kind === 'save' ? '등록 중…' : '근거 자료 등록'}</button></div>
          </fieldset>
        </form>
      )}
    </section>

    <section className="mw-panel">
      <BlockHead title="이 단지에 등록된 자료" eyebrow="DOCUMENTS" icon="draft" detail="텍스트 PDF와 붙여넣은 원문은 이 서버에서만 읽습니다. 외부 서비스로 전송하지 않습니다." />
      {feedback?.area === 'documents' && <Info error={feedback.error}>{feedback.text}</Info>}
      {!documents.length ? <Empty icon="book" title="등록된 자료가 없습니다" detail="위에서 서버 등록 파일을 연결하거나 문서 주소·원문을 등록하세요." /> : (
        <ul className="mw-source-list">{documents.map(item => {
          const href = documentHref(item.kind, item.value)
          const extractable = item.kind === 'text' || (item.kind === 'managed' && /\.pdf$/i.test(item.value))
          return <li key={item.id}>
            <div><div className="mw-eyebrow">{kinds[item.kind]} {item.pending_count ? ` · 확인 대기 ${item.pending_count}건` : ''}</div><strong>{item.title}</strong><p>{item.kind !== 'text' && <>{item.value} · </>}{item.created_at.slice(0, 10)}</p></div>
            <div className="mw-actions">
              {href && <a className="mw-btn" href={href} target="_blank" rel="noreferrer"><Icon name="link" size={15} />원문 열기</a>}
              {href && item.kind === 'managed' && <a className="mw-btn" href={href} download={fileName(item.value)}><Icon name="download" size={15} />원본 다운로드</a>}
              {extractable && <button className="mw-btn" type="button" onClick={() => extract(item.id)} disabled={busy !== null}>{busy?.kind === 'extract' && busy.id === item.id ? '추출 중…' : '확인 후보 추출'}</button>}
            </div>
            {item.kind === 'text' && <details className="mw-text-source"><summary>붙여넣은 원문 보기</summary><pre>{item.value}</pre></details>}
          </li>
        })}</ul>
      )}
    </section>
  </div>
}
