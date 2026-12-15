import { useEffect, useRef, useState } from 'react'
import { api } from '../lib/api'
import { hasMapPosition, type Project } from '../types'
import { Icon } from './Icons'
type Position = object
type KMap = { setBounds: (b: object) => void; setCenter:(p:Position)=>void; setLevel:(v:number)=>void; getLevel:()=>number; relayout:()=>void }
type KSDK = { maps: {
  load:(cb:()=>void)=>void; Map:new(el:HTMLElement,options:unknown)=>KMap;
  LatLng:new(lat:number,lng:number)=>Position;
  LatLngBounds:new()=>{extend:(position:Position)=>void};
  CustomOverlay:new(options:unknown)=>{setMap:(map:KMap|null)=>void}
} }
declare global {interface Window {kakao?:KSDK}}
let loader:Promise<KSDK>|null=null
async function loadSdk() {
  if(window.kakao?.maps?.Map) return window.kakao
  if(loader) return loader
  loader=(async()=>{
    const res=await api('map/client-config')
    if(!res.ok) throw Error()
    const {clientKey}=await res.json()
    if(!clientKey) throw Error()
    return new Promise<KSDK>((resolve,reject)=>{
      const script=document.createElement('script')
      script.src='https://dapi.kakao.com/v2/maps/sdk.js?autoload=false&appkey='+encodeURIComponent(clientKey)
      const timer=window.setTimeout(()=>{script.remove();reject(Error())},10000)
      script.onload=()=>{if(!window.kakao?.maps){clearTimeout(timer);reject(Error());return}
        window.kakao.maps.load(()=>{clearTimeout(timer);resolve(window.kakao!)})}
      script.onerror=()=>{clearTimeout(timer);script.remove();reject(Error())}
      document.head.append(script)
    })
  })().catch(e=>{loader=null;throw e})
  return loader
}
export default function KakaoView({projects,onSelect,onBack,onSettings}:{
  projects:Project[];onSelect:(p:Project)=>void;onBack:()=>void;onSettings:()=>void
}){
  const container=useRef<HTMLDivElement>(null)
  const [ready,setReady]=useState(false), [error,setError]=useState(false)
  useEffect(()=>{
    let active=true
    let ro:ResizeObserver|undefined
    const clear:(()=>void)[]=[]
    void loadSdk().then(sdk=>{
      if(!container.current || !active) return
      const {maps}=sdk
      const m=new maps.Map(container.current,{center:new maps.LatLng(37.53,126.994),level:7})
      const bounds=new maps.LatLngBounds()
      const placed=projects.filter(hasMapPosition)
      placed.forEach(p=>{
        const pos=new maps.LatLng(p.lat!,p.lng!)
        bounds.extend(pos)
        const button=document.createElement('button')
        button.className='kakao-marker';button.textContent=p.name;button.title='단지 상세 보기';button.onclick=()=>onSelect(p)
        const overlay=new maps.CustomOverlay({map:m,position:pos,content:button,yAnchor:1})
        clear.push(()=>overlay.setMap(null))
      })
      if(placed.length>1) m.setBounds(bounds)
      else if(placed.length) m.setCenter(new maps.LatLng(placed[0].lat!,placed[0].lng!))
      ro=new ResizeObserver(()=>m.relayout());ro.observe(container.current);setReady(true)
    }).catch(()=>{if(active)setError(true)})
    return ()=>{active=false;ro?.disconnect();clear.forEach(f=>f())}
  },[projects,onSelect])
  return <div className="kakao-wrap"><div className="kakao-canvas" ref={container}/>
    {!ready&&!error&&<span className="kakao-loading">카카오 지도를 연결하고 있어요…</span>}
    {error&&<div className="kakao-message"><Icon name="map" size={28}/><strong>카카오 지도 연결을 확인해 주세요</strong>
      <p>카카오맵 사용 활성화와 사이트 도메인 등록이 필요합니다.</p>
      <button onClick={onSettings}>설정 · 진단 열기 <Icon name="right" size={12}/></button></div>}
    <button className="provider-back" onClick={onBack}>기본 지도로 돌아가기</button>
  </div>
}
