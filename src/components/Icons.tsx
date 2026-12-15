import type { CSSProperties } from 'react'
const paths = {
  map: <><path d="m3 5 6-2 6 3 6-2v15l-6 2-6-3-6 2zM9 3v15m6-12v15"/></>,
  layers: <><path d="m12 3 9 5-9 5-9-5zM3 12l9 5 9-5M3 16l9 5 9-5"/></>,
  panels: <><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></>,
  compare: <><path d="M4 19V9m5 10V4m6 15v-6m5 6V6"/></>,
  draft: <><path d="M14 3H5v18h14V8zM14 3v5h5M8 12h8m-8 4h6"/></>,
  search:<><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></>,
  settings:<><path d="m9 3-.5 2.3-2 .9-2.2-.7-2 3.5L4 10.7v2.5l-1.7 1.7 2 3.5 2.2-.7 2 .9L9 21h5l.6-2.4 2.1-.9 2.1.7 2-3.5-1.7-1.7v-2.5l1.7-1.7-2-3.5-2.1.7-2.1-.9L14 3z"/><circle cx="11.5" cy="12" r="3.1"/></>,
  pin:<><path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0Z"/><circle cx="12" cy="10" r="2.3"/></>,
  down:<path d="m7 10 5 5 5-5"/>, right:<path d="m9 6 6 6-6 6"/>,
  filter:<><path d="M3 6h5m4 0h9M3 12h10m4 0h4M3 18h3m4 0h11"/><circle cx="10" cy="6" r="2"/><circle cx="15" cy="12" r="2"/><circle cx="8" cy="18" r="2"/></>,
  reset:<><path d="M4 5v5h5M4.5 10a8 8 0 1 1 .5 6"/></>,
  buildings:<><path d="M2 21h20M4 21V7l8-4v18m0-13 7 2v11M7 9v1m0 2v1m0 2v1m9-4v1m0 2v1"/></>,
  box:<><path d="m12 3 9 5v9l-9 5-9-5V8zM3 8l9 5 9-5M12 13v9M7 6l10 5"/></>,
  list:<><path d="M9 6h12M9 12h12M9 18h12M3 6h1m-1 6h1m-1 6h1"/></>,
  sort:<><path d="M4 6h14M4 11h10m-10 5h5m9-6v11m-3-3 3 3 3-3"/></>,
  expand:<><path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/></>,
  clock:<><circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l4 2"/></>,
  check:<path d="m4 12 5 5L20 6"/>, close:<path d="m6 6 12 12M6 18 18 6"/>,
  arrow:<path d="M4 12h16m-6-6 6 6-6 6"/>, info:<><circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-11v1"/></>,
  db:<><ellipse cx="12" cy="5.5" rx="8" ry="3.5"/><path d="M4 5.5V18c0 5 16 5 16 0V5.5M4 12c0 5 16 5 16 0"/></>,
  download:<><path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/></>,
  copy:<><rect x="8" y="8" width="12" height="13" rx="2"/><path d="M15 5V3H3v13h2"/></>,
  link:<><path d="m10 13 4-4m-5 0 3-3a4 4 0 0 1 6 6l-3 3m-1 0-3 3a4 4 0 1 1-6-6l3-3"/></>,
  bookmark:<><path d="M6 3h12v18l-6-4-6 4z"/></>,
  globe:<><circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/></>,
  shield:<><path d="m12 2 8 4v6c0 5-8 10-8 10S4 17 4 12V6z"/><path d="m8 12 3 3 5-6"/></>,
  book:<><path d="M3 4h6q3 0 3 3v14q0-3-3-3H3zm18 0h-6q-3 0-3 3v14q0-3 3-3h6z"/></>,
}
export type IconName = keyof typeof paths
export function Icon({ name, size = 18, className, style }: {
  name: IconName; size?: number; className?: string; style?: CSSProperties
}) {
  return <svg width={size} height={size} viewBox="0 0 24 24" stroke="currentColor" fill="none"
    strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className} style={style}>
    {paths[name]}
  </svg>
}
export function BrandMark() {
  return <svg width="34" height="38" viewBox="0 0 36 40" fill="none" aria-hidden="true">
    <g stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round">
      <path d="M3 33V15l7-4v18l5 3V7l7-4v25l5 3V12l6 4v20l-7-4-5 3-12-7v8z"/>
      <path d="m3 15 6 3m6-11 7 4m-7 21 6 3m1-7 5 3M9 18v10"/>
    </g>
  </svg>
}
