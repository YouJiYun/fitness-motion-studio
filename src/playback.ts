import {measure,visible,type View,type Point,type Frame} from './engine.ts'
export function playbackFrame(frames:Frame[],time:number,w:number,h:number,view:View,side:number,complete:boolean){
  let l=0,r=frames.length
  while(l<r){const m=(l+r)>>1;if(frames[m].t<=time)l=m+1;else r=m}
  const a=frames[l-1],b=frames[l],near=!b?a:!a?b:time-a.t<=b.t-time?a:b
  if(!near)return
  if(Math.abs(time-near.t)<=.004)return near
  if(!complete||!a||!b||a.interval==null||a.interval!==b.interval||a.people!==1||b.people!==1||b.t-a.t>.6)return Math.abs(time-near.t)<=.055?near:undefined
  const u=(time-a.t)/(b.t-a.t)
  const mix=(p:Point,q:Point)=>({x:p.x+(q.x-p.x)*u,y:p.y+(q.y-p.y)*u,visibility:Math.min(p.visibility,q.visibility),inferred:'temporal' as const,betweenObserved:!p.inferred&&!q.inferred})
  const prev=frames[l-2],next=frames[l+1],dt=b.t-a.t
  const points=a.points.map((p,j)=>{
    const q=b.points[j];if(!visible(p)||!visible(q))return {x:0,y:0,visibility:0}
    const out=mix(p,q)
    for(const key of ['x','y'] as const){
      const d=q[key]-p[key],m=(v:number)=>d*v<=0?0:Math.sign(v)*Math.min(Math.abs(v),1.5*Math.abs(d))
      const m0=prev?.interval===a.interval&&visible(prev.points[j])?m((q[key]-prev.points[j][key])*dt/(b.t-prev.t)):d
      const m1=next?.interval===b.interval&&visible(next.points[j])?m((next.points[j][key]-p[key])*dt/(next.t-a.t)):d
      out[key]=p[key]+(3-2*u)*u*u*d+u*(1-u)*((1-u)*m0-u*m1)
    }return out
  })
  for(const [j,k] of [[11,23],[12,24],[23,25],[24,26],[25,27],[26,28],[11,13],[12,14],[13,15],[14,16],[29,31],[30,32]]){
    if(!visible(points[j])||!visible(points[k]))continue
    const vector=(p:Point[])=>[(p[k].x-p[j].x)*w,(p[k].y-p[j].y)*h]
    const A=vector(a.points),B=vector(b.points),length=Math.hypot(...A)*(1-u)+Math.hypot(...B)*u
    // Keep Cartesian interpolation unless opposing endpoint vectors would
    // collapse an otherwise measurable limb below the projection threshold.
    const min=k>=27?5:k===23||k===24?4:2
    if(Math.hypot(...vector(points))>=min||Math.min(Math.hypot(...A),Math.hypot(...B))<min)continue
    const angle=Math.atan2(A[1],A[0]),delta=Math.atan2(B[1],B[0])-angle,theta=angle+u*Math.atan2(Math.sin(delta),Math.cos(delta))
    points[k]={...points[k],x:points[j].x+length*Math.cos(theta)/w,y:points[j].y+length*Math.sin(theta)/h}
  }
  const world=a.world&&b.world?a.world.map((p,j)=>{const q=b.world![j];if(!q||![p.z,q.z].every(Number.isFinite)||(!p.inferred&&p.visibility<.6)||(!q.inferred&&q.visibility<.6))return {x:0,y:0,z:0,visibility:0};return {...mix(p,q),z:p.z+(q.z-p.z)*u}}):undefined
  return {...measure({t:time,interval:a.interval,viewRatio:a.viewRatio,points,world,people:1},w,h,view,side),interpolated:true}
}
