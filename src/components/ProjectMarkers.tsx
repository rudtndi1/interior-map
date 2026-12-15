import { useMemo, useState } from 'react'
import type { ReactElement } from 'react'
import L from 'leaflet'
import { Marker, Popup, Tooltip, useMapEvents } from 'react-leaflet'
import type { Project } from '../types'

type Props = {
  points: Project[]
  onSelect: (p: Project) => void
  pin: (p: Project) => ReactElement
}
const pos = (p: Project): L.LatLngTuple => [p.lat!, p.lng!]

// At national scale thousands of individual markers obscure each other. Groups are
// anchored to a real member's coordinate; an unmapped project never enters a group.
export function ProjectMarkers({ points, onSelect, pin }: Props) {
  const [view, setView] = useState(0)
  const map = useMapEvents({ moveend: () => setView(n => n + 1) })
  const groups = useMemo(() => {
    if (points.length <= 80) return null
    const groups = new Map<string, Project[]>()
    const bounds = map.getBounds().pad(0.25)
    const cell = 52
    for (const project of points) {
      if (!bounds.contains(pos(project))) continue
      const pixel = map.project(pos(project), map.getZoom())
      const key = `${Math.floor(pixel.x / cell)}:${Math.floor(pixel.y / cell)}`
      const bucket = groups.get(key)
      if (bucket) bucket.push(project)
      else groups.set(key, [project])
    }
    return [...groups]
  }, [map, points, view])
  if (!groups) return <>{points.map(pin)}</>
  return <>{groups.map(([key, group]) => {
    if (group.length === 1) return pin(group[0])
    const bounds = L.latLngBounds(group.map(pos))
    const canZoom = map.getZoom() < map.getMaxZoom() && !bounds.getNorthEast().equals(bounds.getSouthWest())
    const label = `실제 단지 ${group.length}곳 · ${canZoom ? '확대' : '목록 열기'}`
    const icon = L.divIcon({ className: 'atlas-group', html: `<span>${group.length.toLocaleString()}</span>`,
      iconSize: [40, 32], iconAnchor: [20, 16] })
    return <Marker key={'group:' + key} position={pos(group[0])} icon={icon} title={label} alt={label}
      eventHandlers={canZoom ? { click: () => map.fitBounds(bounds, { padding: [40, 40], maxZoom: 18 }) } : {}}>
      <Tooltip direction="top" className="project-tip">{label}</Tooltip>
      {!canZoom && <Popup><div className="atlas-group-list"><strong>이 위치의 공고 {group.length}건</strong>
        {group.map(p => <button type="button" key={p.id} onClick={() => onSelect(p)}>{p.name}</button>)}
      </div></Popup>}
    </Marker>
  })}</>
}
