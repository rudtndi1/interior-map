import { useEffect, useMemo, useState } from 'react'
import L from 'leaflet'
import { MapContainer, Marker, ScaleControl, TileLayer, Tooltip, useMap } from 'react-leaflet'
import { renderToStaticMarkup } from 'react-dom/server'
import 'leaflet/dist/leaflet.css'
import { gradeClass, hasMapPosition, type Project } from '../types'
import { Icon } from './Icons'
import KakaoView from './KakaoView'
import { ProjectMarkers } from './ProjectMarkers'
import cachedTiles from '../tileManifest.json'
import './map.css'
const localTiles=new Set(cachedTiles)
const tileUrl='https://tiles.osm.kr/hot/{z}/{x}/{y}.png'
const home:L.LatLngTuple=[37.526,126.993]
function position(p:Project):L.LatLngTuple {return [p.lat!,p.lng!]}
function ViewTools({points,resetKey}:{points:Project[];resetKey:number}){
  const map=useMap()
  const [level,setLevel]=useState(map.getZoom())
  const key=points.map(p=>`${p.id}:${p.lat}:${p.lng}`).join(',')
  function fit(){
    const w=map.getSize().x
    if(points.length===1) map.setView(position(points[0]),14)
    else if(points.length>1){
      if(points.length===12 && points.every(p=>p.sample)){
        map.setView(home,Math.max(11,Math.min(13,12+Math.log2(w/625))))
      }else map.fitBounds(L.latLngBounds(points.map(position)),{padding:[45,50],maxZoom:14})
    }else map.setView(home,12)
  }
  useEffect(()=>{map.invalidateSize();fit()},[map,key,resetKey])
  useEffect(()=>{
    const fn=()=>setLevel(map.getZoom());map.on('zoomend',fn)
    const observer=new ResizeObserver(()=>map.invalidateSize());observer.observe(map.getContainer())
    return()=>{map.off('zoomend',fn);observer.disconnect()}
  },[map])
  return <div className="carto-tools" aria-label="지도 조작">
    <div><button aria-label="지도 확대하기" onClick={()=>map.zoomIn(1)} disabled={level>=18}>+</button>
      <button aria-label="지도 축소하기" onClick={()=>map.zoomOut(1)} disabled={level<=6}>−</button></div>
    <button className="recenter" aria-label="전체 단지 위치로 이동" onClick={fit}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
        <circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2.5"/><path d="M12 2v4m0 12v4M2 12h4m12 0h4"/></svg>
    </button></div>
}
const markerArt=renderToStaticMarkup(<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor"
  strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round"><path d="M3 21h18M5 20V6l8-3v17m0-11 6 2v9"/>
  <path d="M8.5 8.5v1m0 2v1m0 2v1m7.5-2v1m0 2v1M10.5 20v-2"/></svg>)
const icons=new Map<string,L.DivIcon>()
function iconFor(grade:string, selected=false){
  const key=grade+'|'+selected
  if(!icons.has(key)) icons.set(key,L.divIcon({className:'atlas-pin '+gradeClass(grade)+(selected?' is-selected':''),
    html:`<span class="marker-body">${markerArt}</span><i class="marker-tip"></i>`,
    iconSize:[32,39],iconAnchor:[16,39],tooltipAnchor:[0,-35]}))
  return icons.get(key)!
}
function FocusSelected({project}:{project?:Project}){
  const map=useMap()
  useEffect(()=>{
    if(!project||!hasMapPosition(project)) return
    map.setView([project.lat!,project.lng!],Math.max(map.getZoom(),13),{animate:true})
  },[map,project?.id])
  return null
}
export default function LiveMap({projects,onSelect,onSettings,resetKey,selectedId}: {
  projects:Project[];onSelect:(p:Project)=>void;onSettings?:()=>void;resetKey:number;selectedId?:string|null
}) {
  const [kakao,setKakao]=useState(false)
  const [tileProblem,setTileProblem]=useState(false)
  const points=useMemo(()=>projects.filter(hasMapPosition),[projects])
  if(kakao) return <KakaoView projects={projects} onSelect={onSelect} onSettings={onSettings} onBack={()=>setKakao(false)}/>
  return <div className="carto-frame"><MapContainer center={home} zoom={12} zoomSnap={.1} zoomControl={false}
    minZoom={6} maxZoom={18} className="atlas-geography" scrollWheelZoom={false} attributionControl={false}>
    <TileLayer url={tileUrl} maxZoom={18} attribution="© OpenStreetMap contributors" eventHandlers={{
      tileloadstart:e=>{
        const coords=e.coords
        const relative=`${coords.z}/${coords.x}/${coords.y}.png`
        if(localTiles.has(relative)) (e.tile as HTMLImageElement).src=import.meta.env.BASE_URL+'map/tiles/'+relative
      },tileerror:()=>setTileProblem(true),tileload:()=>setTileProblem(false),
    }}/>
    <ProjectMarkers points={points} onSelect={onSelect} pin={p=><Marker key={p.id} position={position(p)} icon={iconFor(p.grade,p.id===selectedId)}
      zIndexOffset={p.id===selectedId?900:0} title={p.name+(selectedId===p.id?' · 선택됨':' · 단지 정보')}
      alt={p.name} eventHandlers={{click:()=>onSelect(p)}}>
      <Tooltip direction="top" className="project-tip">{p.name}{p.sample?' · 예시':''}</Tooltip>
    </Marker>}/>
    <FocusSelected project={points.find(p=>p.id===selectedId)}/>
    <ViewTools points={points} resetKey={resetKey}/><ScaleControl imperial={false} position="bottomleft"/>
  </MapContainer>
    <div className="map-north" aria-hidden="true"><span>N</span><svg width="15" height="20" viewBox="0 0 15 20">
      <path d="M7.5 1 1 18l6.5-4z" fill="#34434a"/><path d="m7.5 1 6.5 17-6.5-4z" fill="#879399"/></svg></div>
    {!points.length&&projects.length>0&&<button className="coord-notice" onClick={()=>onSettings?.()}>
      <Icon name="info" size={14}/>좌표 미확인 · 단지 목록 이용<Icon name="right" size={11}/></button>}
    {tileProblem&&<div className="tile-notice" role="status">일부 지도를 불러오지 못했습니다.</div>}
    <div className="map-providers"><button onClick={()=>setKakao(true)}><Icon name="layers" size={12}/>카카오 지도</button>
      <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a></div>
  </div>
}
