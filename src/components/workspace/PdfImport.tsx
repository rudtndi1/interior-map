import { useRef, useState } from 'react'
import type { DragEvent } from 'react'
import { api } from '../../lib/api'
import { Icon } from '../Icons'
import { BlockHead, Info, Tabs, message, payload, request } from './shared'

type PreviewRow = {
  page: number; room: string; item: string; spec: string; product: string; brand: string;
  option: string; note: string; status: string; status_label: string; raw: string;
  image: string; image_status: string
}
type ImportResult = {
  ok: boolean; source_title: string; pages: number; saved: number; updated: number;
  normal: number; spec: number; estimated: number; images: number;
  manual_skipped: number; excluded: number; preview: PreviewRow[]
}
type SearchItem = { title: string; url: string }
type Mode = 'url' | 'file' | 'search'

const statusClass = (status: string) => status === 'normal' ? 'is-normal' : status === 'spec' ? 'is-spec' : 'is-estimated'

export function PdfImport({ projectId, projectName, onDone }: {
  projectId: string; projectName: string; onDone: () => void
}) {
  const [mode, setMode] = useState<Mode>('url')
  const [url, setUrl] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [dragging, setDragging] = useState(false)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [result, setResult] = useState<ImportResult | null>(null)
  const [search, setSearch] = useState<SearchItem[] | null>(null)
  const [searchNote, setSearchNote] = useState('')
  const [selected, setSelected] = useState('')
  const input = useRef<HTMLInputElement>(null)

  async function run(label: string, work: () => Promise<ImportResult>) {
    if (busy) return
    setBusy(label); setError('')
    try {
      const data = await work()
      setResult(data)
      onDone()
    } catch (err) {
      setError(message(err))
    } finally {
      setBusy('')
    }
  }

  function importUrl(address = url) {
    const clean = address.trim()
    if (!clean) { setError('PDF 주소를 입력해 주세요.'); return }
    void run('url', () => request<ImportResult>('pdf-schedule/import', payload('POST', { project_id: projectId, url: clean })))
  }

  function importFile() {
    if (!file) { setError('PDF 파일을 선택하거나 끌어다 놓아 주세요.'); return }
    const form = new FormData()
    form.append('project_id', projectId)
    form.append('file', file)
    void run('file', async () => {
      const res = await api('pdf-schedule/upload', { method: 'POST', body: form })
      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        throw new Error(typeof body.detail === 'string' ? body.detail : 'PDF를 가져오지 못했습니다.')
      }
      return res.json()
    })
  }

  function findPdf() {
    if (busy) return
    setBusy('search'); setError(''); setSearch(null); setSearchNote('')
    request<{ results: SearchItem[]; message: string }>(`pdf-schedule/search?name=${encodeURIComponent(projectName)}`)
      .then(data => {
        setSearch(data.results)
        setSearchNote(data.message)
        setSelected(data.results[0]?.url || '')
      })
      .catch(err => setError(message(err)))
      .finally(() => setBusy(''))
  }

  function drop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault(); setDragging(false)
    const dropped = event.dataTransfer.files?.[0]
    if (!dropped) return
    if (!/\.pdf$/i.test(dropped.name) && dropped.type !== 'application/pdf') {
      setError('PDF 파일만 첨부할 수 있습니다.')
      return
    }
    setError(''); setFile(dropped)
  }

  return <div className="mw-pdf-import">
    <BlockHead title="마감자재리스트 PDF" eyebrow="PDF IMPORT" icon="draft"
      detail="PDF 주소, 파일, 검색으로 가져옵니다. 표를 읽어 자재로 바로 저장하고 확실하지 않은 행은 ‘추정’으로 표시합니다." />
    <Tabs<Mode> value={mode} onChange={next => { setMode(next); setError('') }} label="PDF 가져오기 방법"
      options={[{ key: 'url', label: 'PDF 주소' }, { key: 'file', label: 'PDF 파일' }, { key: 'search', label: 'PDF 찾기' }]} />
    <Info error>{error}</Info>

    {mode === 'url' && <div className="mw-pdf-method">
      <label>PDF 주소<input type="url" value={url} maxLength={3000} placeholder="https://…/마감자재리스트.pdf"
        onChange={event => setUrl(event.target.value)} /></label>
      <button type="button" className="mw-btn mw-primary" disabled={busy !== '' || !url.trim()} onClick={() => importUrl()}>
        <Icon name="download" size={16} />{busy === 'url' ? 'PDF를 읽는 중…' : 'PDF 주소로 가져오기'}
      </button>
      <p className="mw-hint">로그인이 필요하거나 접속이 막힌 주소는 우회하지 않습니다. PDF를 직접 내려받아 파일로 첨부해 주세요.</p>
    </div>}

    {mode === 'file' && <div className="mw-pdf-method">
      <label className={'mw-pdf-drop' + (dragging ? ' is-over' : '')} onDragOver={event => { event.preventDefault(); setDragging(true) }}
        onDragLeave={() => setDragging(false)} onDrop={drop}>
        <input ref={input} type="file" accept="application/pdf,.pdf" onChange={event => { setFile(event.target.files?.[0] || null); setError('') }} />
        <span className="mw-pdf-drop-icon"><Icon name="draft" size={26} /></span>
        <strong>{file ? file.name : 'PDF 파일을 끌어다 놓으세요'}</strong>
        <span>{file ? `${Math.max(1, Math.round(file.size / 1024))} KB · 다른 파일을 고르려면 누르세요` : '또는 눌러서 파일 선택 · 25MB까지'}</span>
      </label>
      <button type="button" className="mw-btn mw-primary" disabled={busy !== '' || !file} onClick={importFile}>
        <Icon name="download" size={16} />{busy === 'file' ? 'PDF를 읽는 중…' : '이 PDF 가져오기'}
      </button>
    </div>}

    {mode === 'search' && <div className="mw-pdf-method">
      <div className="mw-pdf-search-head">
        <div><strong>‘{projectName} 마감자재리스트’</strong><p className="mw-hint">검색 결과는 링크만 사용하며 AI에 보내지 않습니다.</p></div>
        <button type="button" className="mw-btn" disabled={busy !== ''} onClick={findPdf}>
          <Icon name="search" size={16} />{busy === 'search' ? '찾는 중…' : 'PDF 찾기'}
        </button>
      </div>
      {search && (search.length ? <ul className="mw-pdf-search-list">
        {search.map(item => <li key={item.url}>
          <label className="mw-checkbox">
            <input type="radio" name="pdf-search" checked={selected === item.url} onChange={() => setSelected(item.url)} />
            <span><strong>{item.title}</strong><small>{item.url}</small></span>
          </label>
        </li>)}
      </ul> : <p className="mw-hint">{searchNote || 'PDF 링크를 찾지 못했습니다.'}</p>)}
      {search && search.length > 0 && <button type="button" className="mw-btn mw-primary" disabled={busy !== '' || !selected}
        onClick={() => importUrl(selected)}><Icon name="download" size={16} />{busy === 'url' ? 'PDF를 읽는 중…' : '선택한 PDF 가져오기'}</button>}
      <p className="mw-hint">로그인·차단 페이지는 우회하지 않습니다. 열리지 않으면 PDF를 직접 첨부해 주세요.</p>
    </div>}

    {result && <div className="mw-pdf-result">
      <div className="mw-pdf-summary">
        <span><b>{result.pages}</b>쪽</span>
        <span><b>{result.saved}</b>건 저장</span>
        {result.updated > 0 && <span><b>{result.updated}</b>건 갱신</span>}
        <span className="is-normal"><b>{result.normal}</b> 정상</span>
        <span className="is-spec"><b>{result.spec}</b> 사양만</span>
        <span className="is-estimated"><b>{result.estimated}</b> 추정</span>
        <span><b>{result.images}</b> 이미지 연결</span>
      </div>
      <p className="mw-hint">{result.source_title} · 다시 처리하면 같은 행은 갱신하고 직접 수정한 값은 덮어쓰지 않습니다.
        {result.manual_skipped > 0 && ` 직접 수정 ${result.manual_skipped}건 유지.`}{result.excluded > 0 && ` 오류 신고 ${result.excluded}건 제외.`}</p>
      <div className="mw-pdf-preview">
        <table className="mw-table">
          <thead><tr><th>원문</th><th>공간</th><th>품목</th><th>사양</th><th>모델</th><th>제조사</th><th>검증</th></tr></thead>
          <tbody>{result.preview.map((row, index) => <tr key={`${row.page}-${index}`}>
            <td>{row.raw}</td><td>{row.room}</td><td>{row.item}</td><td>{row.spec}</td>
            <td>{row.product || '—'}</td><td>{row.brand || '—'}</td>
            <td><span className={'mc-status ' + statusClass(row.status)}>{row.status_label}</span></td>
          </tr>)}</tbody>
        </table>
      </div>
      <p className="mw-hint">첫 5행만 원문과 비교해 보여줍니다. 나머지 행도 같은 방식으로 저장했습니다.</p>
    </div>}
  </div>
}
