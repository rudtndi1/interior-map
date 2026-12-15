import { useEffect, useState } from 'react'
import { Header, Hero } from './components/Chrome'
import { Explorer } from './components/Explorer'
import { Icon } from './components/Icons'
import { Settings } from './components/Settings'
import { MaterialWorkspace, ProjectDetail } from './components/workspace'
import { useArchive } from './useArchive'
import { hasMapPosition, type Page, type Project } from './types'
import './index.css'
import './components/explorer.css'
function getPage():Page {
  const hash=window.location.hash.slice(1)
  return ['map','materials','compare','draft','review','settings'].includes(hash)?hash as Page:'map'
}
export default function App() {
  const [page,setPage]=useState<Page>(getPage)
  const [selected,setSelected]=useState<Project|null>(null)
  const {projects,demoProjects,materials,status,loading,error,refresh}=useArchive()
  const [scope,setScope]=useState<'auto'|'live'|'sample'>('auto')
  const actualProjects=projects.filter(p=>!p.sample)
  const live=scope==='live'||(scope==='auto'&&actualProjects.some(hasMapPosition))
  const visibleProjects=live?actualProjects:demoProjects
  useEffect(()=>{
    document.title='스펙 아틀라스 · 아파트 마감재 레퍼런스 지도'
    const h=()=>{setPage(getPage());setSelected(null)}
    window.addEventListener('hashchange',h)
    return ()=>window.removeEventListener('hashchange',h)
  },[])
  const navigate=(p:Page)=>{setSelected(null);setPage(p);window.location.hash=p;window.scrollTo(0,0)}
  const displayMaterials=materials.filter(m=>visibleProjects.some(p=>p.id===m.project_id))
  return <><Header page={page} navigate={navigate}/><main className="app-content">
    <Hero page={page} count={visibleProjects.length} materials={displayMaterials.length}
      districts={new Set(visibleProjects.map(p=>p.district||p.region).filter(Boolean)).size}/>
    {error&&<div className="error-notice" role="status"><Icon name="info" size={16}/>{error}
      <button onClick={refresh}>다시 연결</button></div>}
    {loading?<div className="page-loading" role="status"><span className="spinner"/>레퍼런스를 불러오고 있어요.</div>:
      page==='map'?<Explorer key={live?'live':'sample'} projects={visibleProjects} materials={displayMaterials}
        live={live} onScope={(v)=>setScope(v?'live':'sample')} liveCount={projects.filter(p=>!p.sample).length}
        status={status} onSelect={setSelected} navigate={navigate}/>:page==='settings'?<Settings status={status} refresh={refresh}/>:
        <MaterialWorkspace page={page} projects={projects} onChange={refresh}/>}
    <footer className="app-footer"><span><Icon name="layers" size={12}/>SPEC ATLAS</span>
      <span>아파트 마감재 레퍼런스 워크스페이스</span></footer>
  </main>{selected&&<ProjectDetail project={projects.find(p=>p.id===selected.id)||selected}
    onClose={()=>setSelected(null)} onChange={refresh}/>}</>
}
