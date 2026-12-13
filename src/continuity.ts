import {visible,type Point,type Sample} from './engine.ts'
type W=Point&{z:number}
const chain=[[0,11,.4],[0,12,.4],[11,23,1],[12,24,1],[23,11,1],[24,12,1],[11,13,.65],[12,14,.65],[13,15,.53],[14,16,.53],[23,25,.89],[24,26,.89],[25,27,.87],[26,28,.87],[27,29,.19],[28,30,.19],[29,31,.45],[30,32,.45]]
const mid=(v:number[])=>{v.sort((a,b)=>a-b);return v.length?v[v.length>>1]:0}
const finite=(p?:Point)=>!!p&&Number.isFinite(p.x+p.y)
function compatible(a:Sample,b:Sample){
  const ids=[0,11,12,23,24,25,26,27,28].filter(j=>visible(a.points[j])&&visible(b.points[j]))
  if(ids.length<3)return false
  const span=(s:Sample)=>Math.max(.09,...ids.map(j=>s.points[j].y))-Math.min(...ids.map(j=>s.points[j].y))
  const A=span(a),B=span(b),d=mid(ids.map(j=>Math.hypot(a.points[j].x-b.points[j].x,a.points[j].y-b.points[j].y)))
  return Math.min(A,B)>.06&&Math.max(A,B)/Math.min(A,B)<1.9&&d<Math.max(.06,.48*Math.min(A,B))
}
function mix(a:Point,b:Point,u:number):Point{return {x:a.x+(b.x-a.x)*u,y:a.y+(b.y-a.y)*u,visibility:0,inferred:'temporal'}}
export function bridgePresence(data:Sample[]){
  for(let i=0;i<data.length;){if(data[i].people===1){i++;continue}
    const lo=i;while(i<data.length&&data[i].people!==1)i++
    const a=data[lo-1],b=data[i];if(!a||!b||b.t-a.t>2)continue
    if(!compatible(a,b)){
      // An entering subject may only match the following established track.
      // Walk backwards just through contiguous matching detected candidates.
      let next=b
      for(let j=i-1;j>=lo;j--){const f=data[j];if(f.people<2||!compatible(f,next)||b.t-f.t>.3)break;f.detectedPeople=f.people;f.people=1;next=f}
      continue
    }
    for(let k=lo;k<i;k++){const s=data[k],u=(s.t-a.t)/(b.t-a.t);s.detectedPeople=s.people
      if(s.people>1&&compatible(a,s)&&compatible(s,b)){s.people=1;continue}
      s.people=1;s.points=a.points.map((p,j)=>visible(p)&&visible(b.points[j])?mix(p,b.points[j],u):{x:0,y:0,visibility:0})
      if(a.world&&b.world)s.world=a.world.map((p,j)=>{const q=b.world![j];return {...mix(p,q,u),z:p.z+(q.z-p.z)*u}})
    }
  }
}
// Bidirectional priors are relative to the moving parent, not a held screen
// coordinate. Strong/manual evidence remains fixed during the chain projection.
export function regularize(part:Sample[],w:number,h:number){
  const n=part.length;if(!n)return
  const lengths=(a:number,b:number)=>part.flatMap(s=>visible(s.points[a])&&visible(s.points[b])&&!s.points[a].inferred&&!s.points[b].inferred?[Math.hypot((s.points[a].x-s.points[b].x)*w,(s.points[a].y-s.points[b].y)*h)]:[])
  const torso=mid([...lengths(11,23),...lengths(12,24)])
  for(const [a,b,ratio] of chain){
    const obs=part.map(s=>visible(s.points[a])&&visible(s.points[b])&&!s.points[b].inferred)
    if(!obs.some(Boolean))continue
    const len=mid(lengths(a,b))||torso*ratio
    if(len<2)continue
    const floor=mid(part.flatMap((s,i)=>obs[i]&&b>=27?[s.points[b].y*h]:[]))
    let left=-1,right=obs.indexOf(true)
    for(let i=0;i<n;i++){if(obs[i]){left=i;while(++right<n&&!obs[right]){};continue}
      const s=part[i],p=s.points[b],root=s.points[a];if(visible(p)||!visible(root)||p?.manual)continue
      const l=left<0?right:left,r=right>=n?l:right;if(l<0||l>=n)continue
      const u=l===r?0:(s.t-part[l].t)/(part[r].t-part[l].t)
      const delta=(j:number)=>({x:(part[j].points[b].x-part[j].points[a].x)*w,y:(part[j].points[b].y-part[j].points[a].y)*h})
      const A=delta(l),B=delta(r),v=u*u*(3-2*u)
      let x=A.x+(B.x-A.x)*v,y=A.y+(B.y-A.y)*v
      if(p&&finite(p)&&p.visibility>=.15){const sx=(p.x-root.x)*w,sy=(p.y-root.y)*h,d=Math.hypot(sx,sy)
        if(d>len*.5&&d<len*1.6){const f=Math.min(.92,p.visibility*1.6);x+=(sx-x)*f;y+=(sy-y)*f}}
      const d=Math.hypot(x,y);if(d<1)continue
      const scale=(.65*len+.35*Math.min(1.25*len,Math.max(.75*len,d)))/d
      let px=root.x+x*scale/w,py=root.y+y*scale/h
      // One-ended support needs a stable horizontal stance; never pin a foot
      // that is visibly moving or extrapolate a floor across a stride.
      if(b>=27&&l===r&&floor&&Math.abs(root.x-part[l].points[a].x)*w<len*.20&&Math.abs(py*h-floor)<len*.25){px=(px+part[l].points[b].x)/2;py=(py+part[l].points[b].y)/2}
      s.points[b]={x:px,y:py,visibility:0,inferred:'ik'}
    }
  }
  for(const [a,b] of chain){
    const ok=part.map(s=>s.world?.[a]&&s.world[b]?.visibility>=.6&&s.world[a].visibility>=.6&&visible(s.points[b])&&!s.points[b].inferred)
    let l=-1,r=ok.indexOf(true);if(r<0)continue
    for(let i=0;i<n;i++){if(ok[i]){l=i;while(++r<n&&!ok[r]){};continue}
      const s=part[i],root=s.world?.[a],p=s.world?.[b];if(!p||!root||!s.points[b]?.inferred||s.points[b].manual||p.inferred||(!root.inferred&&root.visibility<.6))continue
      const L=l<0?r:l,R=r>=n?L:r,u=L===R?0:(s.t-part[L].t)/(part[R].t-part[L].t)
      const delta=(k:number,j:'x'|'y'|'z')=>part[k].world![b][j]-part[k].world![a][j]
      const v=(j:'x'|'y'|'z')=>delta(L,j)*(1-u)+delta(R,j)*u
      const len=(k:number)=>Math.hypot(delta(k,'x'),delta(k,'y'),delta(k,'z'))
      const d=Math.hypot(v('x'),v('y'),v('z'));if(d<.003)continue
      const scale=((1-u)*len(L)+u*len(R))/d
      s.world![b]={x:root.x+v('x')*scale,y:root.y+v('y')*scale,z:root.z+v('z')*scale,visibility:0,inferred:'temporal'} as W
    }
  }
}
