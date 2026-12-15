import { Icon } from './Icons'
import type { SyncStatus } from '../types'
function compactTime(value:string){
  const d=new Date(value)
  return Number.isNaN(d.getTime())?'시각 미확인':d.toLocaleString('ko-KR',{
    month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false,timeZone:'Asia/Seoul'
  }).replace('. ','.').replace('. ', ' ')
}
export function SyncNote({status,onSettings}:{status:SyncStatus|null;onSettings:()=>void}){
  if(!status) return null
  return <button className="sync-note" onClick={onSettings} aria-label="갱신 내역과 연결 진단 확인">
    <span className={'status-dot '+(status.running?'working':'')}/>
    {status.running?'공고 데이터 갱신 중':status.lastAttempt?'최근 수집 시도 '+compactTime(status.lastAttempt):'공고 수집 준비 중'}
    <Icon name="right" size={11}/></button>
}
