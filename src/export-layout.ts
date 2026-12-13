import type {Frame} from './engine.ts'
import type {MotionAlert} from './alerts.ts'

export type Format='portrait'|'landscape'
export type Rect={x:number;y:number;w:number;h:number}
export const fps=30
export function layout(format:Format){
  const portrait=format==='portrait'
  return portrait?{
    width:720,height:1280,stage:{x:24,y:96,w:672,h:685},panel:{x:24,y:795,w:672,h:449}
  }:{
    width:1280,height:720,stage:{x:24,y:96,w:726,h:588},panel:{x:764,y:96,w:492,h:588}
  }
}
export function contain(box:Rect,w:number,h:number):Rect{
  const scale=Math.min(box.w/w,box.h/h)
  return {x:box.x+(box.w-w*scale)/2,y:box.y+(box.h-h*scale)/2,w:w*scale,h:h*scale}
}
export function sampleCount(duration:number){
  if(!(duration>0&&Number.isFinite(duration)))throw Error('视频时长无效')
  return Math.max(1,Math.ceil(duration*fps-1e-8))
}
export function atFrame(frames:readonly Frame[],t:number){
  let l=0,r=frames.length
  while(l<r){const m=(l+r)>>>1;if(frames[m].t<t)l=m+1;else r=m}
  const a=frames[l-1],b=frames[l],near=!b?a:!a?b:t-a.t<=b.t-t?a:b
  return near&&Math.abs(t-near.t)<=.055?near:undefined
}
export function alertLanes(alerts:readonly MotionAlert[]){
  const ends:number[]=[]
  const items=[...alerts].sort((a,b)=>a.start-b.start||a.end-b.end).map(a=>{
    let lane=ends.findIndex(t=>t<a.start)
    if(lane<0)lane=ends.length
    ends[lane]=a.end
    return {a,lane}
  })
  return {items,count:ends.length}
}
