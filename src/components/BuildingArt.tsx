import { useId } from 'react'
// Original architectural axonometric vignettes, not photographs or project renderings.
export function BuildingArt({variant=0}: {variant?:number}) {
  const id = useId().replace(/:/g, '')
  function tower(x:number,y:number,w:number,d:number,h:number, floors:number, cols:number) {
    const u = .36, v = .46
    const topY=y-h
    return <g key={`${x}-${y}`}>
      <polygon points={`${x},${y} ${x+w},${y+w*u} ${x+w},${topY+w*u} ${x},${topY}`}
        fill={`url(#face-${id})`}/>
      <polygon points={`${x+w},${y+w*u} ${x+w+d},${y+w*u-d*v} ${x+w+d},${topY+w*u-d*v} ${x+w},${topY+w*u}`}
        fill={`url(#side-${id})`}/>
      <polygon points={`${x},${topY} ${x+d},${topY-d*v} ${x+d+w},${topY-d*v+w*u} ${x+w},${topY+w*u}`}
        fill="#9aa398" stroke="#c4c5ad" strokeWidth=".6"/>
      {Array.from({length: floors},(_,r) => <g key={r}>
        {Array.from({length: cols},(_,c) => {
          const wx=x+2+c*(w-2)/cols, wy=topY+3+(wx-x)*u+r*(h-4)/floors
          const ww=(w-4)/cols*.63, wh=h/floors*.58
          return <path key={c} d={`M${wx} ${wy}l${ww} ${ww*u}v${wh}l-${ww} -${ww*u}z`}
            fill={(c+r*5)%9===0?'#a3a18b':'#384650'} opacity=".83"/>
        })}
        {Array.from({length:Math.ceil(cols*.8)},(_,c)=>{
          const dx=c*d/Math.ceil(cols*.8)+1, wy=topY+3+w*u-dx*v+r*(h-4)/floors
          return <path key={'s'+c} d={`M${x+w+dx} ${wy}l2.5 -${2.5*v}v${h/floors*.62}l-2.5 ${2.5*v}z`}
            fill="#303e46" opacity=".85"/>
        })}
        <path d={`M${x} ${topY+(r+1)*h/floors}l${w} ${w*u}l${d} -${d*v}`}
          stroke="#c8c9b6" strokeWidth=".45" opacity=".63"/>
      </g>)}
      {Array.from({length:Math.ceil(cols/2)},(_,n)=>{
        const p=x+n*2*w/cols
        return <path key={n} d={`M${p} ${topY+(p-x)*u}v${h}`} stroke="#a5afaa" strokeWidth="1.1"/>
      })}
      <path d={`M${x+w} ${topY+w*u}v${h}`} stroke="#c9c8b3" strokeWidth="1.3"/>
    </g>
  }
  return <svg viewBox="0 0 170 115" className="building-art" aria-hidden="true">
    <defs><linearGradient id={`face-${id}`} x2="1" y2="1" gradientUnits="objectBoundingBox">
      <stop stopColor="#a4afa9"/><stop offset="1" stopColor="#58686c"/></linearGradient>
      <linearGradient id={`side-${id}`}><stop stopColor="#89948f"/><stop offset="1" stopColor="#4b5b60"/></linearGradient>
      <linearGradient id={`fade-${id}`} x1="0" y1="0" x2="0" y2="1"><stop offset=".55" stopColor="white"/>
        <stop offset="1" stopColor="#555"/></linearGradient>
      <mask id={`mask-${id}`}><rect width="170" height="115" fill={`url(#fade-${id})`}/></mask>
    </defs><g mask={`url(#mask-${id})`}>
      <g className="drawing-grid" stroke="#778b88" strokeWidth=".45" opacity=".3">
        {Array.from({length:11},(_,i)=><path key={i} d={`M${i*17-80} 75l150 55m-45 -57 -160 74`}/>)}</g>
      {variant%3 === 0 ? <>{tower(66,85,27,15,66,16,5)}{tower(103,87,27,13,81,18,5)}
        {tower(42,97,31,15,57,12,5)}{tower(83,100,25,15,68,15,4)}</> :
        variant%3 === 1 ? <>{tower(52,76,32,13,45,10,6)}{tower(92,79,31,13,63,15,5)}
          {tower(65,95,44,16,48,11,8)}{tower(114,100,22,12,55,11,4)}</> :
          <>{tower(81,76,29,14,61,15,5)}{tower(119,91,22,11,58,13,4)}
            {tower(53,91,28,15,48,11,6)}{tower(88,101,29,14,66,16,6)}</>}
    </g></svg>
}
