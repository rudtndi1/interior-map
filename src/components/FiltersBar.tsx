import { useState } from 'react'
import { Icon } from './Icons'
import type { Project, Material } from '../types'
import { grades } from '../types'
export type Filters = { query: string; district: string; grade: string; room: string; item: string; brand: string }
export const emptyFilters: Filters = { query:'', district:'', grade:'', room:'', item:'', brand:'' }
export function Drop({title, value, values, set, icon}: {
  title:string; value:string; values:string[]; set:(value:string)=>void; icon?: 'pin'|'layers'
}) {
  return <label className={'filter-select '+(value?'filled':'')}>
    {icon && <Icon name={icon} size={15}/>}<select aria-label={title} value={value} onChange={e=>set(e.target.value)}>
      <option value="">{title}</option>{values.map(s=><option key={s} value={s}>{s}</option>)}
    </select><Icon name="down" size={13}/></label>
}
export function FiltersBar({ filters:f, onChange, projects, materials }: {
  filters:Filters; onChange:(f:Filters)=>void; projects:Project[]; materials:Material[]
}) {
  const [more,setMore] = useState(false)
  const change=(key:keyof Filters,value:string)=>onChange({...f,[key]:value})
  const unique=(arr:string[])=>[...new Set(arr.filter(Boolean))].sort()
  const active = Object.values(f).filter(Boolean).length
  return <div className="filter-area"><div className="filter-bar">
    <label className="search-field"><Icon name="search" size={17}/>
      <input placeholder="단지명, 주소, 브랜드 검색" aria-label="단지명, 주소, 브랜드 검색"
        value={f.query} onChange={e=>change('query',e.target.value)}/>
      {f.query ? <button aria-label="검색어 지우기" onClick={()=>change('query','')}><Icon name="close" size={14}/></button> :
        <span className="search-hint">검색</span>}
    </label>
    <i className="filter-divider"/>
    <Drop title="전체 지역" value={f.district} values={unique(projects.flatMap(p=>[p.region,p.district]))}
      set={v=>change('district',v)} icon="pin"/>
    <Drop title="가격 기준 등급" value={f.grade} values={grades} set={v=>change('grade',v)} icon="layers"/>
    <Drop title="전체 공간" value={f.room} values={unique(materials.map(m=>m.room))} set={v=>change('room',v)}/>
    <Drop title="전체 품목" value={f.item} values={unique(materials.map(m=>m.item))} set={v=>change('item',v)}/>
    <button className={'more-filters '+(more||f.brand?'selected':'')} onClick={()=>setMore(v=>!v)}
      aria-expanded={more}><Icon name="filter" size={16}/><span>상세 필터</span></button>
    <button className="reset-filters" onClick={()=>{onChange({...emptyFilters});setMore(false)}}>
      <Icon name="reset" size={14}/>초기화{active>0&&<b>{active}</b>}</button>
  </div>{more&&<div className="advanced-filters"><span><Icon name="filter" size={15}/> 상세 조건</span>
    <Drop title="전체 브랜드" value={f.brand} values={unique(materials.map(m=>m.brand))} set={v=>change('brand',v)}/>
    <small>등록된 자재의 브랜드를 기준으로 단지를 찾습니다.</small></div>}</div>
}
export function filterProjects(projects:Project[], materials:Material[], f:Filters) {
  return projects.filter(p=>{
    if(f.district && p.district!==f.district && p.region!==f.district) return false
    if(f.grade && p.grade!==f.grade) return false
    const mats=materials.filter(m=>m.project_id===p.id)
    const q=f.query.trim().toLocaleLowerCase()
    if(q && ![p.name,p.address,...mats.map(m=>m.brand)].join(' ').toLocaleLowerCase().includes(q)) return false
    if(f.room||f.item||f.brand) return mats.some(m=>(!f.room||m.room===f.room)&&(!f.item||m.item===f.item)
      &&(!f.brand||m.brand===f.brand))
    return true
  })
}
