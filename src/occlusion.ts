import {visible,type Point,type Sample,type Exercise} from './engine.ts'
import type {Detailed} from './dense'
import {bridgePresence,regularize} from './continuity.ts'
import {groundShoes} from './stance.ts'
type P=Point&{z?:number}
const med=(v:number[])=>{const a=v.filter(Number.isFinite).sort((a,b)=>a-b);return a.length?(a[(a.length-1)>>1]+a[a.length>>1])/2:NaN}
const inside=(p?:Point)=>!!p&&p.x>.005&&p.y>.005&&p.x<.995&&p.y<.995
const strong=(p?:Point)=>inside(p)&&(p!.manual||p!.visibility>=.60)&&!p!.inferred
function profile(v:number[]){const m=med(v);return {m,tol:Math.max(.30*m,3.5*med(v.map(x=>Math.abs(x-m))))}}
function hermite(v0:number,v1:number,d0:number,d1:number,u:number){
  const d=v1-v0,s=(a:number)=>a*d>0?Math.sign(d)*Math.min(Math.abs(a),1.5*Math.abs(d)):0
  return v0+(3-2*u)*u*u*d+u*(1-u)*((1-u)*s(d0)-u*s(d1))
}
export function reconstruct(input:Sample[],w:number,h:number,side:number,exercise:Exercise,fine:Detailed[]=[]):Sample[]{
  if(!w||!h)return input
  const data=input.map(s=>({...s,points:s.points.map(p=>({...p})),world:s.world?.map(p=>({...p}))}))
  for(const s of data)for(let j=27;j<=32;j++){const p=s.points[j],c=s.world?.[j]?.visibility;if(p&&!p.manual&&p.visibility===0&&inside(p)&&Number.isFinite(c))p.visibility=c!}
  bridgePresence(data)
  const [sh,hi,kn,an,he,to]=[11,23,25,27,29,31].map(j=>j+side)
  const dist=(a:Point,b:Point)=>Math.hypot((a.x-b.x)*w,(a.y-b.y)*h)
  const single=data.filter(s=>s.people===1)
  const cal=(a:number,b:number)=>profile(single.filter(s=>strong(s.points[a])&&strong(s.points[b])).map(s=>dist(s.points[a],s.points[b])))
  const torso=cal(sh,hi),th=cal(hi,kn),shin=cal(kn,an),foot=cal(he,to)
  const footSamples=single.filter(s=>[an,he,to].every(j=>strong(s.points[j])))
  const supportGeometry=[he,to].map(j=>({x:med(footSamples.map(s=>s.points[j].x-s.points[an].x)),y:med(footSamples.map(s=>s.points[j].y-s.points[an].y))}))
  const facing=Math.sign(med(footSamples.map(s=>s.points[to].x-s.points[he].x)))
  const bends=single.filter(s=>[hi,kn,an].every(j=>strong(s.points[j]))&&Math.abs(s.points[kn].x-(s.points[hi].x+s.points[an].x)/2)*w>.15*th.m)
  const bendDir=Math.sign(med(bends.map(s=>s.points[kn].x-(s.points[hi].x+s.points[an].x)/2)))
  const dense=new Map(fine.map(r=>[r.t,r.points]))
  const clipRatios=single.filter(s=>[11,12,23,24].every(j=>strong(s.points[j]))).map(s=>dist(s.points[11],s.points[12])/Math.max(1,(dist(s.points[11],s.points[23])+dist(s.points[12],s.points[24]))/2))
  const defaultRatio=clipRatios.length>=5?med(clipRatios):undefined
  const limbs=new Map([[kn,[hi,th] as const],[an,[kn,shin] as const],[to,[he,foot] as const]])
  for(let i=0;i<data.length;i++){const s=data[i];if(s.people!==1)continue
    for(const [j,[parent,pr]] of limbs){const p=s.points[j],q=s.points[parent];if(!p||p.manual||!visible(q)||!pr.m||!inside(p))continue
      const len=dist(p,q)
      if(Math.abs(len-pr.m)<=pr.tol)continue
      const supported=[data[i-1],data[i+1]].every(n=>n?.people===1&&strong(n.points[j])&&strong(n.points[parent])&&Math.abs(dist(n.points[j],n.points[parent])-len)<.08*pr.m)
      if(!supported)p.visibility=0
    }
    for(const [j,parent,pr] of [[kn,hi,th],[an,kn,shin],[he,an,{m:.45*foot.m}],[to,he,foot]] as const){
      const p=s.points[j],q=s.points[parent]
      if(!p||p.manual||p.inferred||p.visibility<.15||p.visibility>=.6||!inside(p)||!inside(q)||!pr.m)continue
      const d=dist(q,p);if(d<.48*pr.m||d>1.55*pr.m)continue
      const close=[input[i-1],input[i+1]].every(n=>n?.people===1&&Math.abs(n.t-s.t)<=.12&&inside(n.points[j])&&dist(n.points[j],p)<.11*shin.m)
      if(close)p.inferred='soft'
    }
    const pts=dense.get(s.t)
    if(pts&&[11,12].every((n,k)=>pts[n]?.visibility>=.65&&visible(s.points[23+k])&&dist(pts[n],s.points[23+k])<torso.m*.23))
      for(const [j,n] of [[an,15+side],[he,side?22:19],[to,side?20:17]]){const p=s.points[j],q=pts[n];if(!visible(p)&&inside(q)&&q.visibility>=.65)s.points[j]={...q,inferred:'dense'}}
  }
  const fill=(part:typeof data)=>{
    const n=part.length
    for(const j of [11,12,13,14,15,16,23,24,kn,an,he,to]){
      const good=part.flatMap((s,i)=>visible(s.points[j])?[i]:[])
      for(let k=1;k<good.length;k++){const a=good[k-1],b=good[k],dt=part[b].t-part[a].t;if(b===a+1||dt>.45)continue
        const A=part[a].points[j],B=part[b].points[j],p0=good[k-2]??a,p3=good[k+1]??b
        for(let i=a+1;i<b;i++){const p=part[i].points[j];if(p?.manual||!p||!inside(p))continue
          const u=(part[i].t-part[a].t)/dt,coord=(key:'x'|'y')=>hermite(A[key],B[key],p0===a?B[key]-A[key]:(A[key]-part[p0].points[j][key])*dt/(part[a].t-part[p0].t),p3===b?B[key]-A[key]:(part[p3].points[j][key]-B[key])*dt/(part[p3].t-part[b].t),u)
          part[i].points[j]={...p,x:coord('x'),y:coord('y'),inferred:'temporal'}
        }
      }
    }
    const anchors=part.flatMap((s,i)=>[an,he,to].every(j=>strong(s.points[j]))?[i]:[])
    let k=0
    for(let i=0;i<n;i++){const s=part[i],p=s.points;while(k<anchors.length&&anchors[k]<i)k++
      const a=anchors[k-1],b=anchors[k]
      if(a!=null&&b!=null&&i!==b&&shin.m&&foot.m){
        const A=part[a],B=part[b],u=(s.t-A.t)/(B.t-A.t),radius=Math.max(4,.25*shin.m)
        const fixed=supportGeometry.every((q,k)=>Math.hypot((A.points[[he,to][k]].x-A.points[an].x-q.x)*w,(A.points[[he,to][k]].y-A.points[an].y-q.y)*h)<.65*foot.m)&&[an,he,to].every(j=>dist(A.points[j],B.points[j])<radius)&&
          part.slice(a,b+1).every(v=>(!visible(v.points[hi])||Math.abs(v.points[hi].x-A.points[hi].x)*w<.65*th.m)&&(!strong(v.points[an])||dist(v.points[an],A.points[an])<radius))
        if(fixed){
          const interp=(j:number)=>({x:hermite(A.points[j].x,B.points[j].x,0,0,u),y:hermite(A.points[j].y,B.points[j].y,0,0,u),visibility:0,inferred:'support' as const})
          const anchor=interp(an);let ax=anchor.x,ay=anchor.y
          if(visible(p[kn])){const d=dist(p[kn],anchor);if(d>1){ax=p[kn].x+(ax-p[kn].x)*shin.m/d;ay=p[kn].y+(ay-p[kn].y)*shin.m/d}}
          // Project towards the shank circle only inside the support uncertainty band.
          if(Math.hypot((ax-anchor.x)*w,(ay-anchor.y)*h)<=radius){if(!visible(p[an])&&inside(p[an]))p[an]={...anchor,x:ax,y:ay}
            for(const j of [he,to])if(!visible(p[j])&&inside(p[j])&&visible(p[an])){const q=interp(j);p[j]={...q,x:q.x+p[an].x-anchor.x,y:q.y+p[an].y-anchor.y}}
          }
        }
      }
      if((!visible(p[kn])||p[kn].inferred==='temporal')&&!p[kn]?.manual&&inside(p[kn])&&visible(p[hi])&&visible(p[an])&&facing&&facing===bendDir&&th.m&&shin.m){
        const x=(p[an].x-p[hi].x)*w,y=(p[an].y-p[hi].y)*h,d=Math.hypot(x,y)
        if(d>Math.abs(th.m-shin.m)+2&&d<=1.05*(th.m+shin.m)&&y>0){const along=Math.min(th.m,(th.m**2-shin.m**2+d*d)/(2*d)),rad=Math.sqrt(Math.max(0,th.m**2-along**2)),sol={...p[kn],x:p[hi].x+(along*x+facing*rad*y)/d/w,y:p[hi].y+(along*y-facing*rad*x)/d/h,inferred:'ik' as const}
          if(!visible(p[kn]))p[kn]=sol;else if(dist(sol,p[kn])<.3*th.m)p[kn]={...sol,x:.35*sol.x+.65*p[kn].x,y:.35*sol.y+.65*p[kn].y}}
      }
      // Weak observations can corroborate an estimate, never bootstrap one on their own.
      for(const j of [kn,an,he,to]){const q=p[j],src=inputByTime.get(s.t)?.points[j],conf=src?.visibility||s.world?.[j]?.visibility||0
        if(q?.inferred&&src&&inside(src)&&conf>=.35&&dist(src,q)<.15*shin.m){const f=.2*conf;q.x+=f*(src.x-q.x);q.y+=f*(src.y-q.y)}}
    }
    // Symmetric time-weighted smoothing on estimated samples only; retain manual and observed anchors.
    for(const j of [11,12,13,14,15,16,23,24,kn,an,he,to]){
      const orig=part.map(s=>s.points[j])
      for(let i=1;i<n-1;i++){const p=orig[i];if(!p?.inferred||p.manual||!visible(orig[i-1])||!visible(orig[i+1]))continue
        const dt=Math.max(part[i].t-part[i-1].t,part[i+1].t-part[i].t),weight=Math.exp(-2*Math.PI*(exercise==='powerClean'?11:7)*dt)
        const avg=(key:'x'|'y')=>(p[key]+weight*(orig[i-1][key]+orig[i+1][key]))/(1+2*weight)
        part[i].points[j]={...p,x:avg('x'),y:avg('y')}
      }
    }
    regularize(part,w,h)
    groundShoes(part,w,h,side,inputByTime)
    const rv=part.filter(s=>[11,12,23,24].every(j=>strong(s.points[j]))).map(s=>dist(s.points[11],s.points[12])/Math.max(1,(dist(s.points[11],s.points[23])+dist(s.points[12],s.points[24]))/2))
    const medRatio=rv.length>=5?med(rv):defaultRatio;for(const s of part){s.interval=part[0].t;s.viewRatio=medRatio}
    // World positions are hip-relative; never lift a planted 2-D pixel into an invented 3-D depth.
    for(const [j,parent] of [[kn,hi],[an,kn],[he,an],[to,an],[13+side,sh],[15+side,13+side]]){
      const worldDist=(p:P,q:P)=>Math.hypot(p.x-q.x,p.y-q.y,p.z!-q.z!)
      const len=med(part.flatMap(s=>s.world&&strong(s.points[j])&&strong(s.points[parent])?[worldDist(s.world[j],s.world[parent])]:[]))
      if(!(len>0))continue
      let a=-1
      for(let b=0;b<n;b++){const s=part[b];if(!s.world||!strong(s.points[j])||s.world[j]?.visibility<.6)continue
        if(a>=0&&s.t-part[a].t<=.45)for(let i=a+1;i<b;i++){const m=part[i],q=m.world?.[parent];if(!q||!m.world||!m.points[j]?.inferred||m.points[j].manual||(!q.inferred&&q.visibility<.6))continue
          const A=part[a].world![j],B=s.world[j],u=(m.t-part[a].t)/(s.t-part[a].t),v={x:A.x+(B.x-A.x)*u,y:A.y+(B.y-A.y)*u,z:A.z+(B.z-A.z)*u},d=worldDist(v as P,q)
          if(d>.7*len&&d<1.3*len)m.world[j]={x:q.x+(v.x-q.x)*len/d,y:q.y+(v.y-q.y)*len/d,z:q.z+(v.z-q.z)*len/d,visibility:0,inferred:'temporal'}
        }a=b
      }
    }
  }
  const inputByTime=new Map(input.map(s=>[s.t,s]))
  const present=(s:Sample)=>s.people===1&&s.points.length>=33&&[0,11,12,23,24,25,26,27,28].some(j=>visible(s.points[j]))
  let a=0
  for(let i=0;i<=data.length;i++){const s=data[i],gap=i>0&&s&&s.t-data[i-1].t>.6
    if(!s||!present(s)||gap){if(i>a)fill(data.slice(a,i));a=s&&gap&&present(s)?i:i+1}}
  return data
}
