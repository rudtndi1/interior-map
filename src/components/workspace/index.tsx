import { useState } from 'react'
import type { Project } from '../../types'
import { examples } from '../../examples'
import { Compare } from './Compare'
import { Draft } from './Draft'
import { Library, useBasket } from './Library'
import { ProjectDetail } from './ProjectDetail'
import { Review } from './Review'
import { Info, useRead } from './shared'
import type { Page, RecordCard } from './shared'
import './workspace.css'

export { ProjectDetail }
export type { Page as WorkspacePage }
export function MaterialWorkspace(props: { page: Page; projects: Project[]; onChange: () => void }) {
  return <Workspace key={props.page} {...props} />
}
function Workspace({ page, projects, onChange }: { page: Page; projects: Project[]; onChange: () => void }) {
  const rows = useRead<RecordCard[]>(page === 'review' ? null : 'materials', [])
  const basket = useBasket()
  const [selected, setSelected] = useState<string | null>(null)
  const projectList = [...projects, ...examples.filter(p => !projects.some(current => current.id === p.id))]
  const selectedProject = projectList.find(p => p.id === selected)
  function refresh() { rows.reload(); basket.reload(); onChange() }
  return <div className="material-workspace"><Info error>{rows.error}</Info>
    {page === 'materials' && <Library rows={rows.data} projects={projectList} open={project => setSelected(project.id)} basket={basket} loading={rows.busy} />}
    {page === 'compare' && <Compare rows={rows.data} projects={projectList} basket={basket} />}
    {page === 'draft' && <Draft rows={rows.data} projects={projectList} />}
    {page === 'review' && <Review projects={projectList} onChange={onChange} />}
    {selectedProject && <ProjectDetail project={selectedProject} onClose={() => { setSelected(null); basket.reload() }} onChange={refresh} />}
  </div>
}
