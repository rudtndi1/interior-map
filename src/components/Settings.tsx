import { useEffect, useRef, useState } from 'react'
import { api } from '../lib/api'
import { Icon } from './Icons'
import { CoordinateReport } from './CoordinateReport'
import type { SyncStatus } from '../types'
import './settings.css'
function time(value?:string) {
  if(!value) return '아직 없음'
  const d=new Date(value)
  return Number.isNaN(d.getTime())?value:d.toLocaleString('ko-KR',{hour12:false})
}
export function Settings({status,refresh}:{status:SyncStatus|null;refresh:()=>Promise<void>}) {
  const [busy,setBusy]=useState('')
  const [note,setNote]=useState('')
  const [restoreOpen,setRestoreOpen]=useState(false)
  const [text,setText]=useState('')
  const [confirmed,setConfirmed]=useState(false)
  const result=useRef<HTMLDivElement>(null)
  const origin=window.location.origin
  const [aiEnabled,setAiEnabled]=useState(false)
  useEffect(()=>{let active=true;void api('ai/status').then(r=>r.json()).then(s=>{if(active)setAiEnabled(Boolean(s.enabled))}).catch(()=>{});return()=>{active=false}},[])
  async function run(id:string,fn:()=>Promise<string>){
    setBusy(id);setNote('')
    try{setNote(await fn())}catch(e){setNote(e instanceof Error?e.message:'작업에 실패했습니다. 다시 시도해 주세요.')}
    finally{setBusy('');setTimeout(()=>result.current?.focus(),0)}
  }
  async function sync(){
    const r=await api('sync',{method:'POST'})
    if(!r.ok)throw new Error('갱신을 시작하지 못했습니다. 잠시 후 다시 시도해 주세요.')
    await refresh();return '갱신을 요청했습니다. 단계별 결과는 수집 상태에 표시됩니다.'
  }
  async function backup(){
    const r=await api('workspace/backup')
    if(!r.ok){const detail=await r.json();throw new Error(detail.detail||'백업을 저장하지 못했습니다.')}
    const url=URL.createObjectURL(await r.blob()),a=document.createElement('a')
    a.href=url;a.download=`spec-atlas-${new Date().toISOString().slice(0,10)}.json`;a.click()
    setTimeout(()=>URL.revokeObjectURL(url),1000);return '백업 파일을 내려받았습니다.'
  }
  async function restore(){
    let archive:unknown
    try{archive=JSON.parse(text)}catch{throw new Error('백업 파일의 전체 JSON 내용을 붙여넣어 주세요.')}
    const r=await api('workspace/restore',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({archive,confirmed})})
    const data=await r.json()
    if(!r.ok)throw new Error(typeof data.detail==='string'?data.detail:'올바른 백업이 아닙니다.')
    setRestoreOpen(false);setText('');setConfirmed(false);await refresh()
    return `자재 ${data.materials}건과 첨부 ${data.files}개를 포함한 워크스페이스를 복원했습니다.`
  }
  return <div className="settings-grid">
    <CoordinateReport result={status?.coordinateRun} blocked={!status || !!busy || status.running}
      submitting={busy === 'coords'} onRetry={()=>void run('coords',async()=>{
        const response = await api('sync/coordinates', { method:'POST' })
        if (response.status === 409) throw new Error('다른 갱신이 진행 중입니다. 완료된 후 다시 시도해 주세요.')
        if (!response.ok) throw new Error('주소 변환을 시작하지 못했습니다. 연결 상태를 확인해 주세요.')
        await refresh()
        return '주소 변환을 요청했습니다. 최근 재시도에서 이번 결과를 확인하세요.'
      })}/>
    <section className="settings-card"><div className="settings-eyebrow"><Icon name="db" size={16}/>DATA CONNECTION</div>
      <h2>공공데이터 수집</h2><p>청약홈 공고와 주택형을 수집한 뒤 주소에 맞는 좌표를 저장합니다.</p>
      <div className="connection-status"><span className={'connection-light '+(status?.lastSuccess?'ok':'')}/>
        {status?.running?'수집 진행 중':status?.lastSuccess?'최근 성공 기록 있음':'연결 확인 필요'}</div>
      <p className="diagnostic-text" role="status">{status?.message||'수집 결과를 확인할 수 없습니다.'}</p>
      <dl className="sync-counts"><div><dt>공고</dt><dd>{status?.counts?.projects??0}<small>건</small></dd></div>
        <div><dt>주택형</dt><dd>{status?.counts?.models??0}<small>건</small></dd></div>
        <div><dt>좌표 확인</dt><dd>{status?.counts?.coords??0}<small>곳</small></dd></div></dl>
      <div className="settings-detail"><span>마지막 시도</span><b>{time(status?.lastAttempt)}</b></div>
      <div className="settings-detail"><span>공고 수집 성공</span><b>{time(status?.dataSuccess)}</b></div>
      <div className="settings-detail"><span>전체 단계 성공</span><b>{time(status?.lastSuccess)}</b></div>
      <div className="settings-detail"><span>갱신 주기</span><b>매일 · 실행 시 누락분 확인</b></div>
      <button disabled={!!busy||status?.running} onClick={()=>run('sync',sync)}><Icon name="reset" size={15}/>
        {status?.running||busy==='sync'?'갱신 중…':'지금 갱신'}</button>
    </section>
    <section className="settings-card"><div className="settings-eyebrow"><Icon name="globe" size={16}/>MAP PLATFORM</div>
      <h2>카카오 지도 연결</h2><p>카카오 개발자 콘솔의 앱 설정에서, 웹 플랫폼의 사이트 도메인에 아래 주소를 등록하세요.</p>
      <label className="origin-label">등록할 사이트 주소<input value={origin} readOnly aria-label="등록할 사이트 주소"/></label>
      <button onClick={()=>run('copy',async()=>{try{await navigator.clipboard.writeText(origin);return '사이트 주소를 복사했습니다.'}
        catch{throw new Error('주소 입력란을 선택해 복사해 주세요.')}})}><Icon name="copy" size={15}/>주소 복사</button>
      <div className="settings-callout"><Icon name="info" size={17}/><span>페이지 경로가 아닌 프로토콜·도메인·포트까지만 등록합니다.
        배포 주소가 바뀌면 새 주소도 등록해 주세요.</span></div>
      <h3>지도 사용 안내</h3><p>국내 기본 지도를 먼저 표시합니다. 카카오 지도가 열리지 않으면 사이트 도메인 등록과 지도 사용 설정을 확인하세요.</p>
    </section>
    <section className="settings-card"><div className="settings-eyebrow"><Icon name="shield" size={16}/>WORKSPACE BACKUP</div>
      <h2>저장 · 백업</h2><p>사용자 등급, 자재, 첨부 원본과 출처, 확인 대기 기록, 담은 목록과 초안을 백업합니다.
        자동 수집 데이터와 연결 키는 포함하지 않습니다.</p>
      <div className="settings-actions"><button disabled={!!busy} onClick={()=>run('backup',backup)}>
        <Icon name="download" size={15}/>{busy==='backup'?'준비 중…':'백업 다운로드'}</button>
        <button onClick={()=>{setRestoreOpen(v=>!v);setNote('')}}>백업 복원</button></div>
      {restoreOpen&&<form className="restore-form" onSubmit={e=>{e.preventDefault();void run('restore',restore)}}>
        <label>백업 내용<textarea required rows={5} value={text} onChange={e=>setText(e.target.value)}
          placeholder="백업 JSON 파일의 내용을 붙여넣으세요."/></label>
        <label className="restore-consent"><input type="checkbox" checked={confirmed} required
          onChange={e=>setConfirmed(e.target.checked)}/>현재 사용자 기록을 백업 내용으로 교체하는 데 동의합니다.</label>
        <button disabled={!!busy||!confirmed||!text.trim()}>검증 후 복원</button></form>}
    </section>
    <section className="settings-card"><div className="settings-eyebrow"><Icon name="layers" size={16}/>DATA POLICY</div>
      <h2>기록과 제안서</h2><p>자동 수집은 사용자 입력을 변경하지 않습니다. 승인한 자재만 라이브러리와 제안서에 사용합니다.</p>
      <ul className="policy-list"><li><Icon name="check" size={14}/>미확인 사양과 분양가는 추정하지 않음</li>
        <li><Icon name="check" size={14}/>첨부 PDF는 서버 내부에서만 추출</li>
        <li><Icon name="check" size={14}/>{aiEnabled?'AI 연결 설정됨 · 전송 확인 후 제안':'외부 AI 미연결 · 수동 검토용 초안 사용 가능'}</li></ul></section>
    {note&&<div className="settings-feedback" ref={result} role="status" tabIndex={-1}>
      <Icon name="info" size={15}/>{note}<button aria-label="알림 닫기" onClick={()=>setNote('')}><Icon name="close" size={14}/></button>
    </div>}
  </div>
}
