import {includedAngle,visible,type Frame,type Point} from './engine.ts'
import {pro} from './palette.ts'
import {backSection,equivalentAngle,facingOf,netRatio,type Back,type XY} from './spine.ts'

const profile=(ds:number[]|null|undefined)=>ds?.length===9&&ds.every(d=>Number.isFinite(d)&&d>=0)
const contour=(row:Back):row is Back&{depths:number[]}=>row.method==='mask'&&!!profile(row.depths)&&row.edge.length===9&&row.edge.every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y))
const arch=(s:number)=>4*s*(1-s)

// The five reference nodes lie on one quadratic; use the same exact arc in every renderer.
export function spineControl(nodes:XY[]):XY{
  return {x:2*nodes[2].x-(nodes[0].x+nodes[4].x)/2,y:2*nodes[2].y-(nodes[0].y+nodes[4].y)/2}
}
export function spineColor(f:Frame|undefined,backAlert:boolean){
  return backAlert&&f?.spineCalibrated&&Number.isFinite(f.backAngle)?pro.warning:pro.spine
}

export function backAt(rows:Back[],t:number){
  let l=0,r=rows.length
  while(l<r){const i=(l+r)>>1;if(rows[i].t<=t)l=i+1;else r=i}
  const a=rows[l-1],b=rows[l],near=!b?a:!a?b:t-a.t<=b.t-t?a:b
  if(near&&Math.abs(near.t-t)<=.025)return contour(near)?near:null
  if(!a||!b||b.t-a.t>.8||a.interval!==b.interval||b.breakBefore||!contour(a)||!contour(b)||a.inner.length!==b.inner.length)return null
  const u=(t-a.t)/(b.t-a.t),blend=(x:number,y:number)=>x+(y-x)*u*u*(3-2*u)
  const mix=(p:XY[],q:XY[])=>p.map((v,i)=>({x:blend(v.x,q[i].x),y:blend(v.y,q[i].y)}))
  return {...a,t,ratio:blend(a.ratio,b.ratio),depths:a.depths.map((d,i)=>blend(d,b.depths[i])),edge:mix(a.edge,b.edge),inner:mix(a.inner,b.inner)}
}
export function withTrunk(f:Frame,w:number,h:number,side:number,row:Back|null,base:number[]|null):Frame{
 const H=f.points[23+side],S=f.points[11+side],K=f.points[25+side],face=f.people===1?facingOf(f,side):0
 if(!w||!h||f.people!==1||!visible(H)||!visible(S))return f
 const dx=(S.x-H.x)*w,dy=(S.y-H.y)*h,L=Math.hypot(dx,dy);if(L<5)return f
 const ratio=f.values.trunk!=null&&f.values.trunk>=18&&face&&row&&contour(row)&&base&&profile(base)&&(row.interval==null||f.interval==null||row.interval===f.interval)?netRatio(row,base):NaN
 const calibrated=Number.isFinite(ratio)
 let height=0
 if(calibrated&&row?.depths){
   height=Math.min(.09,.70*Math.max(0,ratio))
   // Bound even the curve between sections, not only its five displayed nodes.
   for(let i=0;i<8;i++){
     const peak=Math.max(backSection(i),Math.min(.5,backSection(i+1)))
     height=Math.min(height,.6*Math.min(row.depths[i],row.depths[i+1])/arch(peak))
   }
 }
 const offsets=[0,.25,.5,.75,1].map(s=>height*arch(s))
 const nodes=offsets.map((off,i)=>i===0?{x:H.x,y:H.y}:i===4?{x:S.x,y:S.y}:{x:H.x+i*.25*dx/w+face*dy*off/w,y:H.y+i*.25*dy/h-face*dx*off/h})
 const pix=(p:XY):Point=>({x:p.x*w,y:p.y*h,visibility:1})
 const hip=height>0&&f.values.hip!=null&&visible(K)?includedAngle(pix(nodes[1]),pix(H),pix(K)):null
 return {...f,spineNodes:nodes,spineOffsets:offsets,spineCalibrated:calibrated,backAngle:calibrated?equivalentAngle(ratio):undefined,...(hip!=null?{values:{...f.values,hip},estimated:{...f.estimated,hip:true}}:{})}
}
