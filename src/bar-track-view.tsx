import {useEffect,useMemo,useRef,useState} from 'react'
import type {Sample,Rep} from './engine'
import {loadBarTrack,storeBarTrack,type Mark} from './device'
import type {BarPoint} from './bar-track'
export type {BarPoint} from './bar-track'
const empty:BarPoint[]=[]

async function scan(url:string,frames:readonly Sample[],signal:AbortSignal,progress:(percent:number)=>void){
  const video=document.createElement('video'),canvas=document.createElement('canvas'),worker=new Worker(new URL('./bar-worker.ts',import.meta.url),{type:'module'})
  const dispatch=(payload:object,transfer:Transferable[]=[])=>new Promise<{points?:BarPoint[]}>((resolve,reject)=>{
    const abort=()=>reject(Error('轨迹任务已中断'));signal.throwIfAborted();signal.addEventListener('abort',abort,{once:true})
    worker.onmessage=e=>{signal.removeEventListener('abort',abort);if(e.data.error)reject(Error(e.data.error));else resolve(e.data)}
    worker.onerror=e=>{signal.removeEventListener('abort',abort);reject(Error(e.message))};worker.postMessage(payload,transfer)
  })
  video.muted=true;video.preload='auto';video.playsInline=true
  const wait=(event:string,action:()=>void)=>new Promise<void>((resolve,reject)=>{
    signal.throwIfAborted()
    const clean=()=>{clearTimeout(timer);video.removeEventListener(event,ok);video.removeEventListener('error',fail);signal.removeEventListener('abort',fail)}
    const ok=()=>{clean();resolve()},fail=()=>{clean();reject(Error('视频解码中断'))},timer=setTimeout(fail,15000)
    video.addEventListener(event,ok);video.addEventListener('error',fail);signal.addEventListener('abort',fail)
    try{action()}catch(e){clean();reject(e)}
  })
  try{
    await wait('loadeddata',()=>{video.src=url})
    const scale=Math.min(1,202/video.videoWidth,384/video.videoHeight)
    canvas.width=Math.round(video.videoWidth*scale);canvas.height=Math.round(video.videoHeight*scale)
    const ctx=canvas.getContext('2d',{willReadFrequently:true})
    if(!ctx||!canvas.width||!canvas.height||!Number.isFinite(video.duration))throw Error('无法读取视频尺寸或时长')
    let j=0
    for(let i=0;i/10<video.duration-.002;i++){
      const t=i/10
      signal.throwIfAborted()
      if(i)await wait('seeked',()=>{video.currentTime=t})
      signal.throwIfAborted()
      while(j+1<frames.length&&Math.abs(frames[j+1].t-t)<Math.abs(frames[j].t-t))j++
      const pose=frames[j]
      ctx.drawImage(video,0,0,canvas.width,canvas.height)
      const rgba=ctx.getImageData(0,0,canvas.width,canvas.height).data
      await dispatch({t,w:canvas.width,h:canvas.height,rgba,pose:pose&&Math.abs(pose.t-t)<=.12?pose:{people:0,t,points:[]}},[rgba.buffer])
      if(i%20===0)progress(Math.floor(100*t/video.duration))
    }
    return (await dispatch({done:true})).points!
  }finally{worker.terminate();video.removeAttribute('src');video.load()}
}
function poseScope(frames:readonly Sample[]){
  let h=2166136261
  const mix=(v:number)=>{h=Math.imul(h^Math.round(v*10000),16777619)}
  for(const f of frames){
    mix(f.t);mix(f.people);mix(f.detectedPeople??1)
    for(const i of [15,16]){const p=f.points[i];if(p&&p.visibility>=.5){mix(p.x);mix(p.y)}else mix(-2)}
  }
  return `rim-hub-3:${frames.length}:${h}`
}
export function useBarTrack(id:string|undefined,url:string|undefined,frames:readonly Sample[],marks:readonly Mark[],allowCache:boolean,enabled:boolean){
  const manual=useMemo<BarPoint[]>(()=>marks.filter(m=>Number.isFinite(m.t)&&m.x>=0&&m.x<=1&&m.y>=0&&m.y<=1)
    .slice().sort((a,b)=>a.t-b.t).map((m,i,all)=>({x:m.x,y:m.y,t:m.t,r:null,start:!i||m.start||m.t-all[i-1].t>.18||m.source!==all[i-1].source,source:m.source??'manual'})),[marks])
  const scope=useMemo(()=>poseScope(frames),[frames]),latest=useRef(frames);latest.current=frames
  const key=useMemo(()=>({id,url,scope,allowCache,enabled,hasMarks:manual.length>0}),[id,url,scope,allowCache,enabled,manual.length>0])
  const [state,set]=useState<{key:typeof key;points:BarPoint[];status:string}>()
  useEffect(()=>{
    if(!key.enabled||key.hasMarks||!key.url)return
    const ctl=new AbortController(),update=(points:BarPoint[],status:string)=>{if(!ctl.signal.aborted)set({key,points,status})}
    ;(async()=>{
      if(key.allowCache&&key.id){
        const cached=await loadBarTrack(key.id).catch(()=>undefined)
        if(cached?.scope===key.scope&&Array.isArray(cached.points)){update(cached.points,`已恢复本机端面轨迹 · ${cached.points.length} 点`);return}
      }
      ctl.signal.throwIfAborted()
      const points=await scan(key.url!,latest.current,ctl.signal,p=>update([],`正在本机核对端面运动 · ${p}%`))
      ctl.signal.throwIfAborted()
      const saved=key.allowCache&&key.id&&await storeBarTrack(key.id,{scope:key.scope,points}).catch(()=>false)
      update(points,(points.length?`端面运动已验证 · ${points.length} 点`:'未确认移动端面')+(saved?' · 已缓存':' · 仅本次'))
    })().catch(e=>update([],`端面轨迹未完成：${e.message}`))
    return ()=>ctl.abort()
  },[key])
  if(!enabled)return {points:empty,status:''}
  if(manual.length)return {points:manual,status:'优先显示已有标记'}
  return state?.key===key?{points:state.points,status:state.status}:{points:empty,status:url?'等待核对端面':''}
}
export function BarTrail({points,time,w,h,rep}:{points:readonly BarPoint[];time:number;w:number;h:number;rep?:Pick<Rep,'start'|'end'>|null}){
  const segments=useMemo(()=>points.flatMap((p,i)=>{
    const a=points[i-1];if(!a||p.start||p.t-a.t>.18)return []
    const prev=points[i-2]&&!a.start?points[i-2]:a,next=points[i+1]&&!points[i+1].start?points[i+1]:p
    const control=(lo:number,hi:number,v:number)=>Math.max(Math.min(lo,hi),Math.min(Math.max(lo,hi),v))
    const x1=control(a.x,p.x,a.x+(p.x-prev.x)/6)*w,y1=control(a.y,p.y,a.y+(p.y-prev.y)/6)*h,x2=control(a.x,p.x,p.x-(next.x-a.x)/6)*w,y2=control(a.y,p.y,p.y-(next.y-a.y)/6)*h
    const speed=Math.abs(next.y-prev.y)/Math.max(.001,next.t-prev.t),color=speed<.10?'#F97316':speed<.35?'#FACC15':speed<.65?'#22D3EE':'#4ADE80'
    return [{t:p.t,color,d:`M${a.x*w},${a.y*h} C${x1},${y1} ${x2},${y2} ${p.x*w},${p.y*h}`}]
  }),[points,w,h])
  const rows=points.filter(p=>p.t<=time),last=rows.at(-1)
  if(!last||w<=0||h<=0)return null
  const layers=new Map<string,string[]>()
  for(const s of segments){if(s.t>time)break;const recent=rep?s.t>=rep.start&&s.t<=rep.end:time-s.t<=3.5,key=s.color+(recent?'':'33');const ds=layers.get(key);if(ds)ds.push(s.d);else layers.set(key,[s.d])}
  const cursor=time-last.t<=.12&&(!rep||time<=rep.end)
  return <svg className="overlay" viewBox={`0 0 ${w} ${h}`} style={{pointerEvents:'none'}} aria-label="杠铃轨迹；缺失处断线">
    {[...layers].map(([color,ds])=><g key={color}><path d={ds.join(' ')} className="motionHalo" opacity={color.length>7?.2:1} vectorEffect="non-scaling-stroke"/><path d={ds.join(' ')} stroke={color} fill="none" strokeWidth="2.6" strokeLinecap="round" vectorEffect="non-scaling-stroke"/></g>)}
    {rows.filter((p,i)=>(!i||p.start)&&(i===rows.length-1||rows[i+1].start)).map(p=><circle key={p.t} cx={p.x*w} cy={p.y*h} r={Math.max(1,w*.004)} fill="#ffb745"/>)}
    {cursor&&<g stroke="#ffb745" fill="none">{last.r!=null&&<circle cx={last.x*w} cy={last.y*h} r={last.r*w} strokeWidth="1.5" vectorEffect="non-scaling-stroke"/>}<circle cx={last.x*w} cy={last.y*h} r={Math.max(2,w*.008)} fill="#ffb745"/></g>}
  </svg>
}
