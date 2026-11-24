import { useEffect, useRef, useState } from 'react'
import type { Board, CamResult, Point3 } from '../cam/contracts'

export function playbackPoint(result:CamResult,progress:number):Point3|undefined {
  const segments=result.analysis.segments
  const lengths=segments.map(s=>Math.hypot(s.to.x-s.from.x,s.to.y-s.from.y,s.to.z-s.from.z))
  const total=lengths.reduce((a,b)=>a+b,0)
  let target=total*Math.max(0,Math.min(1,progress))
  for(let i=0;i<segments.length;i++){
    const s=segments[i],length=lengths[i]
    if(target<=length||i===segments.length-1){
      const t=length===0?1:Math.min(1,target/length)
      return {x:s.from.x+t*(s.to.x-s.from.x),y:s.from.y+t*(s.to.y-s.from.y),z:s.from.z+t*(s.to.z-s.from.z)}
    }
    target-=length
  }
}
export function BoardView({board,result,progress,showPaths,showRapids}:{board:Board|null;result:CamResult|null;progress:number;showPaths:boolean;showRapids:boolean}){
  const host=useRef<HTMLDivElement>(null),canvas=useRef<HTMLCanvasElement>(null)
  const [size,setSize]=useState({width:640,height:500})
  useEffect(()=>{
    const el=host.current!
    const observer=new ResizeObserver(entries=>{const b=entries[0].contentRect;setSize({width:b.width,height:b.height})})
    observer.observe(el);return()=>observer.disconnect()
  },[])
  const b=board?.bounds
  const maxX=Math.max(b?.maxX??20,...(board?.drills.map(h=>h.x+h.diameter/2)??[]))+5
  const maxY=Math.max(b?.maxY??20,...(board?.drills.map(h=>h.y+h.diameter/2)??[]))+5
  const scale=Math.max(0.01,Math.min((size.width-100)/maxX,(size.height-100)/maxY))
  const ox=(size.width-maxX*scale)/2,oy=(size.height+maxY*scale)/2
  const sx=(x:number)=>ox+x*scale,sy=(y:number)=>oy-y*scale
  const point=result?playbackPoint(result,progress):undefined
  useEffect(()=>{
    const el=canvas.current!,ctx=el.getContext('2d')!,dpr=window.devicePixelRatio||1
    el.width=Math.round(size.width*dpr);el.height=Math.round(size.height*dpr)
    ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,size.width,size.height)
    if(!board)return
    ctx.fillStyle='#17282a';ctx.fillRect(ox,oy-maxY*scale,maxX*scale,maxY*scale)
    ctx.lineWidth=1;ctx.strokeStyle='#294043'
    for(let x=0;x<=maxX;x+=5){ctx.beginPath();ctx.moveTo(ox+x*scale,oy);ctx.lineTo(ox+x*scale,oy-maxY*scale);ctx.stroke()}
    for(let y=0;y<=maxY;y+=5){ctx.beginPath();ctx.moveTo(ox,oy-y*scale);ctx.lineTo(ox+maxX*scale,oy-y*scale);ctx.stroke()}
    ctx.save();ctx.translate(ox,oy);ctx.scale(scale,-scale)
    for(const poly of board.copper){
      const path=new Path2D()
      for(const ring of [poly.outer,...poly.holes]){ring.forEach((p,i)=>i===0?path.moveTo(p.x,p.y):path.lineTo(p.x,p.y));path.closePath()}
      ctx.fillStyle='#cb8a51';ctx.fill(path,'evenodd')
      ctx.lineWidth=0.7/scale;ctx.strokeStyle='#efbd83';ctx.stroke(path)
    }
    for(const h of board.drills){
      ctx.beginPath();ctx.arc(h.x,h.y,h.diameter/2,0,Math.PI*2);ctx.fillStyle='#111e24';ctx.fill()
      ctx.lineWidth=1.5/scale;ctx.strokeStyle=h.plated?'#f9e1b4':'#91a3bd';ctx.stroke()
    }
    if(result&&showPaths){
      ctx.lineJoin='round';ctx.lineCap='round'
      for(const segment of result.analysis.segments){
        if(segment.rapid&&!showRapids)continue
        if(!segment.rapid&&segment.from.x===segment.to.x&&segment.from.y===segment.to.y)continue
        ctx.setLineDash(segment.rapid?[3/scale,4/scale]:[])
        ctx.strokeStyle=segment.rapid?'#708294':'#68e3d0';ctx.lineWidth=segment.rapid?1/scale:Math.max(1.1/scale,result.diameter*0.25)
        ctx.beginPath();ctx.moveTo(segment.from.x,segment.from.y);ctx.lineTo(segment.to.x,segment.to.y);ctx.stroke()
      }
      ctx.setLineDash([])
      for(const p of result.problems){ctx.strokeStyle='#ff7075';ctx.lineWidth=2/scale;ctx.beginPath();ctx.arc(p.x,p.y,5/scale,0,Math.PI*2);ctx.stroke()}
    }
    ctx.restore()
  },[board,result,showPaths,showRapids,size.width,size.height,ox,oy,scale,maxX,maxY])
  return <div className="board-view" ref={host}>
    <canvas ref={canvas} role="img" aria-label={board?`Cuivre et parcours de ${board.name}`:'Aucun circuit chargé'} />
    {!board&&<div className="canvas-empty"><span className="empty-symbol">＋</span><h2>Un circuit, des parcours.</h2><p>Chargez un Gerber ou choisissez un circuit d’essai.</p></div>}
    {board&&<svg className="guides" width={size.width} height={size.height} aria-hidden="true">
      <path d={`M ${sx(0)} ${sy(0)-20} V ${sy(0)} H ${sx(0)+20}`} fill="none" stroke="#a8bbcc" />
      <text x={sx(0)+25} y={sy(0)+4}>X</text><text x={sx(0)-4} y={sy(0)-27}>Y</text>
      <text x={size.width/2} y={size.height-16} textAnchor="middle">{(board.bounds.maxX-board.bounds.minX).toFixed(3)} × {(board.bounds.maxY-board.bounds.minY).toFixed(3)} mm · grille 5 mm</text>
      {point&&showPaths&&<g transform={`translate(${sx(point.x)},${sy(point.y)})`}><circle r="7" fill="#fff" stroke="#14252a" strokeWidth="2"/><path d="M -12 0 H 12 M 0 -12 V 12" stroke="#fff" /></g>}
    </svg>}
  </div>
}
