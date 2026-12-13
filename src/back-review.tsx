import {createContext,useEffect,useMemo,useRef,useState} from 'react'
import type {Frame} from './engine'
import {extractBack,facingOf,neutral,equivalentAngle,type Back} from './spine'
import {loadBack,storeBack} from './device'
import {backAt} from './trunk'
import type {PoseLandmarker} from '@mediapipe/tasks-vision'
const drawing=()=>{const c=document.createElement('canvas'),ctx=c.getContext('2d',{willReadFrequently:true})!;return (v:HTMLVideoElement)=>{const w=360,h=Math.round(w*v.videoHeight/v.videoWidth);if(c.width!==w||c.height!==h){c.width=w;c.height=h}ctx.drawImage(v,0,0,w,h);return ctx.getImageData(0,0,w,h)}}
async function createDetector(){
 const {PoseLandmarker,FilesetResolver}=await import('@mediapipe/tasks-vision')
 return PoseLandmarker.createFromOptions(await FilesetResolver.forVisionTasks('/runtime/wasm'),{baseOptions:{modelAssetPath:'/runtime/pose_landmarker_full.task'},runningMode:'IMAGE',numPoses:2,outputSegmentationMasks:true})
}
function masked(pose:PoseLandmarker,surface:HTMLCanvasElement,img:ImageData,f:Frame,side:number){
 let row:Back|null=null
 if(surface.width!==img.width||surface.height!==img.height){surface.width=img.width;surface.height=img.height}
 surface.getContext('2d')!.putImageData(img,0,0)
 pose.detect(surface,r=>{const masks=r.segmentationMasks??[]
   try{const close=r.landmarks.flatMap((p,i)=>[11+side,23+side].every(j=>p[j]&&Math.hypot(p[j].x-f.points[j].x,p[j].y-f.points[j].y)<.12)?[i]:[])
     if(close.length!==1)return;const m=masks[close[0]];if(!m)return
     row=extractBack(img,f,side,facingOf(f,side),{width:m.width,height:m.height,data:m.getAsFloat32Array()})
   }finally{masks.forEach(m=>m.close())}
 });return row as Back|null
}
export async function scanBack(url:string,frames:Frame[],side:number,signal:AbortSignal,available?:(p:PoseLandmarker|null)=>void){
 const pose=await createDetector();available?.(pose)
 const v=document.createElement('video');v.muted=true;v.preload='auto';const pixels=drawing(),rows:Back[]=[],surface=document.createElement('canvas')
 const wait=(name:string,act:()=>void)=>new Promise<void>((ok,no)=>{const end=()=>{clearTimeout(timer);v.removeEventListener(name,yes);v.removeEventListener('error',fail);signal.removeEventListener('abort',fail)},yes=()=>{end();ok()},fail=()=>{end();no(Error('轮廓视频读取中断'))},timer=setTimeout(fail,15000);v.addEventListener(name,yes);v.addEventListener('error',fail);signal.addEventListener('abort',fail,{once:true});act()})
 Object.assign(v.style,{position:'fixed',width:'2px',height:'2px',opacity:'.01',pointerEvents:'none',bottom:'0'});v.playsInline=true;document.body.append(v)
 try{signal.throwIfAborted();await wait('loadeddata',()=>{v.src=url})
   await new Promise<void>((ok,no)=>{let idx=0,last=-1,token=0,timer:ReturnType<typeof setTimeout>
     const clean=()=>{clearTimeout(timer);v.cancelVideoFrameCallback(token);v.onended=v.onerror=null;signal.removeEventListener('abort',abort)}
     const abort=()=>{clean();no(Error('轮廓视频中断或超时'))}
     const watch=()=>{clearTimeout(timer);timer=setTimeout(abort,20000)}
     const tick:VideoFrameRequestCallback=(_,m)=>{try{signal.throwIfAborted();watch();const t=m.mediaTime
       while(idx+1<frames.length&&Math.abs(frames[idx+1].t-t)<=Math.abs(frames[idx].t-t))idx++
       const f=frames[idx];if(f&&Math.abs(f.t-t)<.055&&t-last>=.16&&f.people===1&&f.detectedPeople==null&&f.values.trunk!=null){
         last=t;const row=masked(pose,surface,pixels(v),f,side);if(row)rows.push({...row,t})
       }token=v.requestVideoFrameCallback(tick)
     }catch(e){clean();no(e)}}
     signal.addEventListener('abort',abort,{once:true});v.onended=()=>{clean();ok()};v.onerror=abort;watch();token=v.requestVideoFrameCallback(tick);v.playbackRate=1;v.play().catch(e=>{clean();no(e)})
   })
   return rows
 }finally{available?.(null);pose.close();v.pause();v.removeAttribute('src');v.load();v.remove()}
}
export function useBack(id:string|undefined,url:string|undefined,samplesKey:unknown,frames:Frame[],frame:Frame|undefined,side:number,video:HTMLVideoElement|null,allow:boolean,enabled:boolean){
 const [rows,set]=useState<Back[]>([]),[live,update]=useState<Back|null>(null),[status,tell]=useState(''),getPixels=useMemo(drawing,[]),latest=useRef(frames);latest.current=frames
 const activeDetector=useRef<PoseLandmarker|null>(null),local=useRef<Promise<PoseLandmarker>|null>(null)
 useEffect(()=>()=>{const p=local.current;local.current=null;p?.then(d=>d.close()).catch(()=>{})},[url,enabled])
 const ready=frames.some(f=>f.values.trunk!=null)
 useEffect(()=>{set([]);tell('');if(!id||!url||!enabled||!ready)return;const ctl=new AbortController()
   ;(async()=>{if(allow){const existing=await loadBack(id);if(existing){if(!ctl.signal.aborted){set(existing);tell('已恢复本机背侧轮廓')}return}}
     tell('正在本机核对背侧轮廓…');const result=await scanBack(url,latest.current,side,ctl.signal,p=>{if(!ctl.signal.aborted)activeDetector.current=p});ctl.signal.throwIfAborted();set(result)
     const stored=allow&&await storeBack(id,result);if(!ctl.signal.aborted)tell(stored?'背侧轮廓已缓存':'背侧轮廓仅在本次使用')
   })().catch(e=>{if(!ctl.signal.aborted)tell(`轮廓核对未完成：${e.message}`)});return()=>{activeDetector.current=null;ctl.abort()}
 },[id,url,side,ready,allow,enabled,samplesKey])
 useEffect(()=>{update(null);if(!enabled||!frame||!video?.videoWidth||video.readyState<2)return
   let cancelled=false,timer:ReturnType<typeof setTimeout>
   const draw=()=>{if(video.seeking||Math.abs(video.currentTime-frame.t)>=.06)return;const img=getPixels(video);update(extractBack(img,frame,side,facingOf(frame,side)));clearTimeout(timer)
     if(video.paused&&frame.values.trunk!=null&&!rows.length)timer=setTimeout(async()=>{
       try{const pose=activeDetector.current??await(local.current??=createDetector());if(cancelled||video.seeking||!video.paused||Math.abs(video.currentTime-frame.t)>.04)return;const row=masked(pose,document.createElement('canvas'),getPixels(video),frame,side);if(row)update(row)}
       catch{if(!cancelled)tell('当前帧分割不可用，未确认体表曲线。')}
     },110)}
   draw();video.addEventListener('seeked',draw);return()=>{cancelled=true;clearTimeout(timer);video.removeEventListener('seeked',draw)}
 },[frame,video,enabled,side,getPixels,rows])
 const base=useMemo(()=>neutral(rows),[rows]);const close=frame&&rows.reduce<Back|undefined>((b,r)=>!b||Math.abs(r.t-frame.t)<Math.abs(b.t-frame.t)?r:b,undefined)
 const exact=close&&frame&&Math.abs(close.t-frame.t)<=.025?close:null
 const confirmed=live&&close&&frame&&Math.abs(close.t-frame.t)<.18&&Math.abs(live.ratio-close.ratio)<.035&&live.edge.every((p,i)=>Math.hypot(p.x-close.edge[i].x,p.y-close.edge[i].y)<.035)
 const between=frame&&frame.people===1&&frame.values.trunk!=null?backAt(rows,frame.t):null
 const current=exact??between??(frame&&live?.method==='mask'&&Math.abs(live.t-frame.t)<.004?live:frame&&live&&Math.abs(frame.t-live.t)<.04&&(!rows.length||confirmed)?live:null)
 return {rows,base,current,status,angle:base!=null&&current&&(current.method==='mask'||confirmed)?equivalentAngle(current.ratio-base):null}
}
export type BackInspection=ReturnType<typeof useBack>
export const BackContext=createContext<{info:BackInspection;sideView:boolean}|null>(null)
export function BackTrace({back,duration,seek}:{back:BackInspection;duration:number;seek:(n:number)=>void}){
 const [open,toggle]=useState(false);const {rows,base,angle,current,status}=back
 let last=-1;const d=base==null||!open?'':rows.map(r=>{const cmd=r.t-last>.4?'M':'L';last=r.t;return `${cmd}${r.t/duration*600},${60-Math.min(60,equivalentAngle(r.ratio-base)/2)}`}).join(' ')
 return <div className="backTrace"><button onClick={()=>toggle(!open)}>腰背轮廓 {angle!=null?`≈${angle.toFixed(1)}°`:current?'候选 / 待校准':'—'} {open?'▴':'▾'}</button>{open&&<><small>{status}。{current&&`弓高/弦长 ${(100*current.ratio).toFixed(1)}%，`}{base!=null&&`直立基线 ${(100*base).toFixed(1)}%。`}体表估计，不是腰椎角。衣物、护腰可能影响读数。</small>{base!=null&&<svg viewBox="0 0 600 65" aria-label="体表等效弧度变化" onClick={e=>{const b=e.currentTarget.getBoundingClientRect();seek((e.clientX-b.left)/b.width*duration)}}><path d={d} fill="none" stroke="#ffb483" strokeWidth="2"/></svg>}</>}</div>
}
