import { BrandMark, Icon, type IconName } from './Icons'
import type { Page } from '../types'
const links: { page: Page; name: string; icon: IconName }[] = [
  { page: 'map', name: '레퍼런스 지도', icon: 'map' },
  { page: 'materials', name: '자재 라이브러리', icon: 'layers' },
  { page: 'compare', name: '품목 비교', icon: 'compare' },
  { page: 'draft', name: '제안서 초안', icon: 'draft' },
]
export function Header({ page, navigate }: {page: Page; navigate: (p: Page) => void}) {
  return <header className="topbar">
    <button className="brand" onClick={() => navigate('map')} aria-label="스펙 아틀라스 홈">
      <BrandMark/><span>SPEC<span className="wordmark-light">ATLAS</span><small>스펙 아틀라스</small></span>
    </button>
    <nav className="main-nav" aria-label="주요 메뉴">
      {links.map(l => <button key={l.page} onClick={() => navigate(l.page)}
        className={page === l.page || (page === 'review' && l.page === 'materials') ? 'active' : ''}>
        <Icon name={l.icon} size={16}/>{l.name}</button>)}
    </nav>
    <div className="header-end"><button className={'settings-link ' + (page === 'settings' ? 'active' : '')}
      onClick={() => navigate('settings')}><Icon name="settings" size={17}/><span>설정 · 진단</span></button>
      <span className="workspace-avatar" title="스펙 아틀라스 워크스페이스">S</span></div>
  </header>
}
export const pageTitles: Record<Page, [string, string, string]> = {
  map: ['REFERENCE EXPLORER', '레퍼런스 지도', '전국 분양 단지와 공간별 마감재를 한눈에 탐색하세요.'],
  materials: ['MATERIAL LIBRARY', '자재 라이브러리', '확인한 마감재와 근거 자료를 한곳에서 관리하세요.'],
  compare: ['MATERIAL COMPARISON', '품목 비교', '단지별 같은 품목의 사양과 출처를 비교하세요.'],
  draft: ['SPECIFICATION STUDIO', '제안서 초안', '저장한 자재를 바탕으로 검토용 스펙 초안을 작성하세요.'],
  review: ['REVIEW QUEUE', '확인 대기', '원문과 추출 후보를 대조하고 확인한 항목만 승인하세요.'],
  settings: ['WORKSPACE SETTINGS', '설정 · 진단', '데이터 연결 상태를 확인하고 워크스페이스를 백업하세요.'],
}
export function Hero({ page, count, materials, districts }: {
  page: Page; count: number; materials: number; districts: number
}) {
  const [eyebrow, title, sub] = pageTitles[page]
  return <section className="page-hero"><div>
    <div className="eyebrow"><i/>{eyebrow}</div><h1>{title}</h1><p>{sub}</p>
  </div>{page === 'map' && <div className="metrics" aria-label="전체 아카이브 현황">
    {([{icon:'buildings',name:'등록 단지',count,unit:'곳'},
      {icon:'layers',name:'자재 레퍼런스',count:materials,unit:'건'},
      {icon:'pin',name:'탐색 지역',count:districts,unit:'곳'}] as const).map(m =>
      <div className="metric" key={m.name}><span><Icon name={m.icon} size={14}/>{m.name}</span>
        <strong>{m.count.toLocaleString()}<small>{m.unit}</small></strong></div>)}
  </div>}</section>
}
