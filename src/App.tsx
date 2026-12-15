import { useEffect, useState } from 'react'
import { Header, Hero } from './components/Chrome'
import { Icon } from './components/Icons'
import { Settings } from './components/Settings'
import { Flow } from './components/flow/Flow'
import { MaterialWorkspace } from './components/workspace'
import { useArchive } from './useArchive'
import type { Page } from './types'
import './index.css'
import './components/explorer.css'
function getPage(): Page {
  const hash = window.location.hash.slice(1)
  return ['map', 'materials', 'compare', 'draft', 'review', 'settings'].includes(hash) ? hash as Page : 'map'
}
export default function App() {
  const [page, setPage] = useState<Page>(getPage)
  const { projects, demoProjects, materials, status, loading, error, refresh } = useArchive()
  useEffect(() => {
    document.title = '스펙 아틀라스 · 아파트 마감재 레퍼런스 지도'
    const h = () => setPage(getPage())
    window.addEventListener('hashchange', h)
    return () => window.removeEventListener('hashchange', h)
  }, [])
  const navigate = (p: Page) => { setPage(p); window.location.hash = p; window.scrollTo(0, 0) }
  if (page === 'map') {
    return <Flow projects={projects.length ? projects : demoProjects} loading={loading} error={error} refresh={refresh} navigate={navigate} />
  }
  const districts = new Set(projects.map(p => p.district || p.region).filter(Boolean)).size
  return <><Header page={page} navigate={navigate} /><main className="app-content">
    <Hero page={page} count={projects.length} materials={materials.length} districts={districts} />
    {error && <div className="error-notice" role="status"><Icon name="info" size={16} />{error}
      <button onClick={refresh}>다시 연결</button></div>}
    {loading ? <div className="page-loading" role="status"><span className="spinner" />레퍼런스를 불러오고 있어요.</div>
      : page === 'settings' ? <Settings status={status} refresh={refresh} />
        : <MaterialWorkspace page={page} projects={projects} onChange={refresh} />}
    <footer className="app-footer"><span><Icon name="layers" size={12} />SPEC ATLAS</span>
      <span>아파트 마감재 레퍼런스 워크스페이스</span></footer>
  </main></>
}
