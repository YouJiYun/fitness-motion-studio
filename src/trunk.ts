import {includedAngle,visible,type Frame,type Point} from './engine.ts'
import {equivalentAngle,facingOf,type Back,type XY} from './spine.ts'

export function backAt(rows:Back[],t:number){
  let l=0,r=rows.length
  while(l<r){const i=(l+r)>>1;if(rows[i].t<=t)l=i+1;else r=i}
  const a=rows[l-1],b=rows[l],near=!b?a:!a?b:t-a.t<=b.t-t?a:b
  if(near&&Math.abs(near.t-t)<=.025)return near
  if(!a||!b||b.t-a.t>.8||a.interval!==b.interval||!a.depths||!b.depths||a.depths.length!==b.depths.length)return null
  const u=(t-a.t)/(b.t-a.t),blend=(x:number,y:number)=>x+(y-x)*u*u*(3-2*u)
  const mix=(p:XY[],q:XY[])=>p.map((v,i)=>({x:blend(v.x,q[i].x),y:blend(v.y,q[i].y)}))
  return {...a,t,ratio:blend(a.ratio,b.ratio),depths:a.depths.map((d,i)=>blend(d,b.depths[i])),edge:mix(a.edge,b.edge),inner:mix(a.inner,b.inner)}
}
export function withTrunk(f:Frame,w:number,h:number,side:number,row:Back|null,base:number|null):Frame{
 const H=f.points[23+side],S=f.points[11+side],K=f.points[25+side],ear=f.points[7+side],face=f.people===1?facingOf(f,side):0
 if(!w||!h||f.people!==1||!visible(H)||!visible(S))return f
 const dx=(S.x-H.x)*w,dy=(S.y-H.y)*h,L=Math.hypot(dx,dy);if(L<5)return f
 const calibrated=row!=null&&base!=null&&face!==0
 const height=calibrated?Math.min(.24,.70*Math.max(0,row.ratio-base)):0
 const ds=row?.depths??[],shape=ds.map((d,i)=>Math.max(0,d-ds[0]-(ds.at(-1)!-ds[0])*i/(ds.length-1))),max=Math.max(0,...shape)
 const offsets=[0,.25,.5,.75,1].map((u,i)=>i===0||i===4?0:height*(max>.005?shape[Math.max(0,Math.min(shape.length-1,Math.round((u-.16)/.70*(shape.length-1))))]/max:4*u*(1-u)))
 const nodes=offsets.map((off,i)=>({x:H.x+i*.25*dx/w+face*dy*off/w,y:H.y+i*.25*dy/h-face*dx*off/h}))
 if(visible(ear)){nodes[4]={x:S.x+.2*(ear.x-S.x),y:S.y+.2*(ear.y-S.y)}}
 const pix=(p:XY):Point=>({x:p.x*w,y:p.y*h,visibility:1})
 const hip=f.values.hip!=null&&visible(K)?includedAngle(pix(nodes[1]),pix(H),pix(K)):null
 return {...f,spineNodes:nodes,spineOffsets:offsets,spineCalibrated:calibrated,backAngle:calibrated?equivalentAngle(row.ratio-base):undefined,values:{...f.values,hip},estimated:{...f.estimated,hip:hip!=null}}
}
