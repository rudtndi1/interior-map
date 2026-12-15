import { useEffect, useMemo, useState } from 'react'
import type { Material, Project, Page, SyncStatus } from '../types'
import { grades, gradeClass, hasMapPosition } from '../types'
import { Icon } from './Icons'
import { emptyFilters, filterProjects, FiltersBar } from './FiltersBar'
import { ProjectList } from './ProjectList'
import LiveMap from './LiveMap'
import { SyncNote } from './SyncNote'
export function Explorer({projects,materials,status,onSelect,navigate,live,onScope,liveCount}: {
  live:boolean; onScope:(v:boolean)=>void; liveCount:number;
  projects:Project[]; materials:Material[]; status:SyncStatus|null; onSelect:(p:Project)=>void; navigate:(p:Page)=>void
}) {
  const [filters,setFilters] = useState({...emptyFilters})
  const [expanded, setExpanded] = useState(false)
  const filtered=useMemo(()=>filterProjects(projects,materials,filters),[projects,materials,filters])
  const isExample=projects.length>0&&projects.every(p=>p.sample)
  const mapped=filtered.filter(hasMapPosition).length
  useEffect(()=> {
    if(!expanded) return
    const escape=(e:KeyboardEvent)=>{ if(e.key==='Escape') setExpanded(false) }
    document.addEventListener('keydown',escape)
    const old=document.body.style.overflow
    document.body.style.overflow='hidden'
    return ()=> {document.removeEventListener('keydown',escape);document.body.style.overflow=old}
  },[expanded])
  return <>
    <FiltersBar projects={projects} materials={materials} filters={filters} onChange={setFilters}/>
    <div className="explorer-layout">
      <section className={'map-panel '+(expanded?'expanded':'')} aria-label="단지 분포 지도">
        <div className="map-heading"><h2><Icon name="map" size={18}/>단지 분포 지도</h2>
          <div className="map-heading-end"><div className="scope-choice" role="group" aria-label="표시할 자료">
            <button className={live?'chosen':''} aria-pressed={live} onClick={()=>onScope(true)}>실제 공고</button>
            <button className={!live?'chosen':''} aria-pressed={!live} onClick={()=>onScope(false)}>예시 단지</button>
          </div>
            <i/><button className="icon-button" aria-label={expanded?'지도 축소':'지도 확대'}
              onClick={()=>setExpanded(e=>!e)}><Icon name={expanded?'close':'expand'} size={15}/></button></div>
        </div>
        <div className="map-frame">
          <LiveMap projects={filtered} onSelect={onSelect} onSettings={()=>navigate('settings')}
            resetKey={expanded?1:0}/>
          <span className="map-context"><Icon name="pin" size={13}/>
            {filters.district|| (isExample ? '서울특별시' : '대한민국')}
            <Icon name="right" size={11}/><b>{live?`실제 단지 ${mapped.toLocaleString()}곳`:'예시 단지'}</b></span>
        </div>
        <div className="map-legend"><strong>가격 기준 등급</strong>{grades.map(g=><span key={g}>
          <i className={'grade-dot '+gradeClass(g)}/>{g}</span>)}</div>
      </section>
      <ProjectList projects={filtered} materials={materials} onSelect={onSelect} onReset={()=>setFilters({...emptyFilters})}/>
    </div>
    <div className="data-note"><span><Icon name="info" size={14}/>
      {isExample?'예시 단지와 자재를 표시합니다.':
      `실제 공고만 표시합니다. 좌표가 없는 공고 ${(filtered.length-mapped).toLocaleString()}건은 목록에서 확인하세요.`}
      <SyncNote status={status} onSettings={()=>navigate('settings')}/></span>
      <button onClick={()=>live?navigate('settings'):onScope(true)}><Icon name={live?'clock':'db'} size={13}/>
        {live?'수집 상태 확인':`청약홈 실제 공고 ${liveCount.toLocaleString()}건 보기`}<Icon name="right" size={12}/></button>
    </div>
    <div className="workflow-links">
      {([{page:'review',icon:'book',title:'확인 대기',desc:'추출한 자재 검토'},
        {page:'compare',icon:'compare',title:'품목 비교',desc:'단지별 스펙 비교'},
        {page:'draft',icon:'draft',title:'제안서 초안',desc:'검토용 스펙 작성'}] as const).map(link=>
        <button key={link.page} onClick={()=>navigate(link.page)}><span className="workflow-icon"><Icon name={link.icon} size={20}/></span>
          <span><strong>{link.title}</strong><small>{link.desc}</small></span><Icon name="arrow" size={16}/></button>)}
    </div>
  </>
}
