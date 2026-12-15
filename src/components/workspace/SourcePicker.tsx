import { useState } from 'react'
import { Icon } from '../Icons'
import { Empty, Info, normalized, useRead } from './shared'
import type { Managed } from './shared'
import './source-picker.css'

const PAGE_SIZE = 8
const sizes = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 1 })
export const fileName = (path: string) => path.slice(path.lastIndexOf('/') + 1)

function fileSize(bytes: number) {
  if (bytes < 1024) return `${sizes.format(bytes)} B`
  if (bytes < 1024 ** 2) return `${sizes.format(bytes / 1024)} KB`
  return `${sizes.format(bytes / 1024 ** 2)} MB`
}

export function SourcePicker({ linkedPaths, pendingPath, disabled, onConnect }: {
  linkedPaths: ReadonlySet<string>
  pendingPath: string | null
  disabled: boolean
  onConnect: (file: Managed) => void
}) {
  const managed = useRead<Managed[]>('material-sources/managed', [])
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(PAGE_SIZE)
  const term = normalized(query)
  const matches = managed.data.filter(file => normalized(`${file.path} ${file.format}`).includes(term))

  return <div className="mw-source-picker">
    <p className="mw-notice mw-source-picker-note"><Icon name="info" size={17} /><span><strong>이 화면에서는 파일을 직접 업로드할 수 없습니다.</strong> 서버에 미리 등록된 PDF·이미지·엑셀만 연결할 수 있습니다. 등록된 파일이 없다면 문서 주소나 복사한 원문을 등록하세요.</span></p>
    <div className="mw-source-picker-toolbar">
      <div><h3>서버 등록 파일</h3><p className="mw-hint">‘이 단지에 연결’을 누르면 파일 이름으로 바로 저장됩니다.</p></div>
      <button className="mw-btn" type="button" disabled={managed.busy || disabled} onClick={managed.reload}><Icon name="reset" size={16} />목록 새로고침</button>
    </div>
    {managed.busy ? <p className="mw-source-picker-state mw-hint" role="status">서버 등록 파일을 확인하는 중입니다…</p> : managed.error ? (
      <Info error>파일 목록을 불러오지 못했습니다. {managed.error} ‘목록 새로고침’으로 다시 시도할 수 있습니다.</Info>
    ) : !managed.data.length ? (
      <Empty icon="box" title="서버에 등록된 파일이 없습니다" detail="파일이 서버에 등록된 뒤 ‘목록 새로고침’을 누르면 연결할 수 있습니다." />
    ) : (
      <>
        {(managed.data.length > PAGE_SIZE || query) && <label>서버 파일 검색<input type="search" value={query} placeholder="파일 이름 또는 형식으로 검색" onChange={e => { setQuery(e.target.value); setLimit(PAGE_SIZE) }} /></label>}
        {matches.length === 0 ? (
          <p className="mw-source-picker-state mw-hint" role="status">검색 조건과 일치하는 파일이 없습니다.</p>
        ) : (
          <ul className="mw-source-picker-list" aria-label="연결할 수 있는 서버 파일">
            {matches.slice(0, limit).map(file => {
              const linked = linkedPaths.has(file.path)
              const name = fileName(file.path)
              const folder = file.path.slice(0, -(name.length + 1))
              const label = linked ? '이 단지에 연결됨' : pendingPath === file.path ? '연결 중…' : '이 단지에 연결'
              return <li key={file.path} className="mw-source-picker-row">
                <div className="mw-source-picker-file">
                  <span className="mw-source-picker-file-icon"><Icon name="draft" size={19} /></span>
                  <div><strong>{name}</strong><p>{file.format} · {fileSize(file.size)}{folder && <> · {folder}</>}</p></div>
                </div>
                <button className={`mw-btn${linked ? ' mw-source-picker-linked' : ''}`} type="button" aria-label={`${label}: ${file.path}`} aria-disabled={linked || disabled} onClick={() => { if (!linked && !disabled) onConnect(file) }}>
                  <Icon name={linked ? 'check' : 'link'} size={15} />{label}
                </button>
              </li>
            })}
          </ul>
        )}
        {matches.length > limit && <button type="button" className="mw-btn mw-source-picker-more" onClick={() => setLimit(current => current + PAGE_SIZE)}>파일 더 보기 ({limit}/{matches.length})<Icon name="down" size={15} /></button>}
      </>
    )}
  </div>
}
