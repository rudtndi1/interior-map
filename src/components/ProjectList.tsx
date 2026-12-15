import { useEffect, useRef, useState } from 'react'
import { api } from '../lib/api'
import { Icon } from './Icons'
import { gradeClass, type Project, type Material } from '../types'

const photoCache = new Map<string, string>()
const uploadPath = (path: string) => path ? `${import.meta.env.BASE_URL}uploads/${path}` : ''

function ProjectPhoto({ project, index }: { project: Project; index: number }) {
  const [path, setPath] = useState(project.image || photoCache.get(project.id) || '')
  const [failed, setFailed] = useState(false)
  const holder = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (project.image) { photoCache.set(project.id, project.image); setPath(project.image) }
  }, [project.image, project.id])
  useEffect(() => {
    if (path || failed || project.sample) return
    const element = holder.current
    if (!element) return
    let active = true
    let timer = 0
    let tries = 0
    const load = () => {
      api(`project-image/${encodeURIComponent(project.id)}`).then(res => res.ok ? res.json() : null).then(data => {
        if (!active) return
        if (data?.path) { photoCache.set(project.id, data.path); setPath(data.path) }
        else if (data?.status === 'pending' && tries < 3) { tries += 1; timer = window.setTimeout(load, 2500) }
      }).catch(() => {})
    }
    if (!('IntersectionObserver' in window)) { load(); return () => { active = false; window.clearTimeout(timer) } }
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return
      observer.disconnect(); load()
    }, { root: element.closest('.results-scroll'), rootMargin: '160px' })
    observer.observe(element)
    return () => { active = false; observer.disconnect(); window.clearTimeout(timer) }
  }, [path, failed, project.id, project.sample])
  const src = failed ? '' : uploadPath(path)
  return <span className="building-art-wrap" ref={holder}>
    {src
      ? <img className="building-art project-photo" src={src} alt="" loading="lazy" onError={() => { photoCache.delete(project.id); setFailed(true) }} />
      : <img className="building-art" src={`${import.meta.env.BASE_URL}design/residence-${index % 3}.svg`} alt="" />}
  </span>
}
export function ProjectList({projects,materials,onSelect,onReset}: {
  projects:Project[]; materials:Material[]; onSelect:(p:Project)=>void; onReset:()=>void
}) {
  const [limit,setLimit]=useState(30)
  const [sort,setSort] = useState('recent')
  const materialCounts = new Map<string, number>()
  for (const material of materials) materialCounts.set(material.project_id, (materialCounts.get(material.project_id) || 0) + 1)
  const sorted=[...projects].sort((a,b)=>sort==='name'?a.name.localeCompare(b.name,'ko'):
    sort==='size'?(b.households??0)-(a.households??0):b.date.localeCompare(a.date))
  return <section className="results-panel"><div className="results-heading">
    <h2><Icon name="list" size={18}/>단지 목록 <b className="count-chip">{projects.length}</b></h2>
    <label className="sort-select"><Icon name="sort" size={14}/>
      <select aria-label="단지 정렬" value={sort} onChange={e=>setSort(e.target.value)}>
        <option value="recent">최근 공고순</option><option value="size">세대수순</option><option value="name">단지명순</option>
      </select><Icon name="down" size={12}/></label></div>
    <div className="results-scroll" aria-label="단지 검색 결과">
      {sorted.slice(0,limit).map((p,i)=> <button key={p.id} className={'project-card cat-'+gradeClass(p.grade)} onClick={()=>onSelect(p)}>
        <span className="card-badges"><span className={'grade-tag '+gradeClass(p.grade)}><i/>{p.grade}</span>
          <span className="district-badge">{p.district || p.region}</span>{p.sample&&<span className="example-label">예시</span>}
          {(materialCounts.get(p.id) || 0) > 0 && <span className="material-badge"><Icon name="layers" size={11}/>자재 {materialCounts.get(p.id)}</span>}
        </span>
        <span className="project-name">{p.name}</span>
        <span className="project-address"><Icon name="pin" size={12}/>{p.address||'주소 미확인'}</span>
        <ProjectPhoto project={p} index={i} />
        <span className="card-facts"><span>세대수 <b>{p.households?.toLocaleString()??'미확인'}</b></span>
          <i/><span>주택형 <b>{p.models.length}</b></span><i/>
          <span>자재 <b>{materialCounts.get(p.id) || 0}</b></span>
          <Icon name="right" size={14}/></span>
      </button>)}
      {sorted.length>limit&&<button className="standard-button" onClick={()=>setLimit(n=>n+30)}>
        다음 단지 더 보기 ({Math.min(limit,sorted.length)} / {sorted.length.toLocaleString()})</button>}
      {!sorted.length&&<div className="empty-results"><Icon name="search" size={30}/>
        <h3>검색 결과가 없습니다</h3><p>검색어나 필터 조건을 바꿔 보세요.</p>
        <button className="standard-button" onClick={onReset}>필터 초기화</button></div>}
    </div>
  </section>
}
