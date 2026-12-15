import { useCallback, useEffect, useState } from 'react'
import { api } from './lib/api'
import { examples } from './examples'
import type { Project, Material, SyncStatus } from './types'
export async function read<T>(path: string): Promise<T> {
  const res = await api(path)
  if (!res.ok) throw new Error('데이터를 불러오지 못했습니다.')
  return res.json()
}
export function useArchive() {
  const [projects, setProjects] = useState<Project[]>([])
  const [demoProjects,setDemoProjects] = useState<Project[]>(examples)
  const [materials, setMaterials] = useState<Material[]>([])
  const [status, setStatus] = useState<SyncStatus | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const refresh = useCallback(async () => {
    try {
      const [actual, mats, grades, sync] = await Promise.all([
        read<Project[]>('projects'), read<Material[]>('materials'),
        read<Record<string,string>>('grades'), read<SyncStatus>('sync/status'),
      ])
      setDemoProjects(examples.map(p=>({...p,grade:grades[p.id]||p.grade})))
      const source = actual
      setProjects(source.map(p => ({ ...p, grade: grades[p.id] || p.grade || '미지정' })))
      setMaterials(mats)
      setStatus(sync)
      setError('')
    } catch {
      setError('저장소 연결을 확인해 주세요. 마지막 목록 또는 예시를 표시합니다.')
      setProjects(previous => previous)
    } finally { setLoading(false) }
  }, [])
  useEffect(() => { void refresh() }, [refresh])
  useEffect(() => {
    let active = true
    let polling = false
    async function poll() {
      if (polling) return
      polling = true
      try {
        if (!status?.running) { await refresh(); return }
        const latest = await read<SyncStatus>('sync/status')
        if (!active) return
        if (!latest.running || (!status.counts.coords && latest.counts.coords > 0)) await refresh()
        else setStatus(latest)
      } catch {
        if (active) setError('갱신 상태를 불러오지 못했습니다. 마지막으로 확인한 결과를 표시합니다.')
      } finally { polling = false }
    }
    const id = window.setInterval(() => { void poll() }, status?.running ? 3500 : 60000)
    return () => { active = false; window.clearInterval(id) }
  }, [refresh, status?.running, Boolean(status?.counts.coords)])
  return { projects, demoProjects, materials, status, loading, error, refresh }
}
