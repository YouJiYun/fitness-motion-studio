import {createContext,useEffect,useMemo,useRef,useState} from 'react'
import type {Frame} from './engine'
import {extractBack,facingOf,neutral,netRatio,equivalentAngle,filterBackRows,type Back} from './spine'
import {loadBack,storeBack} from './device'
import {backAt} from './trunk'
import type {PoseLandmarker} from '@mediapipe/tasks-vision'
const drawing=()=>{const c=document.createElement('canvas'),ctx=c.getContext('2d',{willReadFrequently:true})!;return (v:HTMLVideoElement)=>{const w=Math.min(640,v.videoWidth),h=Math.round(w*v.videoHeight/v.videoWidth);if(c.width!==w||c.height!==h){c.width=w;c.height=h}ctx.drawImage(v,0,0,w,h);return ctx.getImageData(0,0,w,h)}}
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
export async function scanBack(url:string,frames:Frame[],side:number,signal:AbortSignal){
 const pose=await createDetector()
 const v=document.createElement('video');v.muted=true;v.preload='auto';const pixels=drawing(),rows:Back[]=[],surface=document.createElement('canvas')
 const wait=(name:string,act:()=>void)=>new Promise<void>((ok,no)=>{const end=()=>{clearTimeout(timer);v.removeEventListener(name,yes);v.removeEventListener('error',fail);signal.removeEventListener('abort',fail)},yes=()=>{end();ok()},fail=()=>{end();no(Error('轮廓视频读取中断'))},timer=setTimeout(fail,15000);v.addEventListener(name,yes);v.addEventListener('error',fail);signal.addEventListener('abort',fail,{once:true});act()})
 Object.assign(v.style,{position:'fixed',width:'2px',height:'2px',opacity:'.01',pointerEvents:'none',bottom:'0'});v.playsInline=true;document.body.append(v)
 try{signal.throwIfAborted();await wait('loadeddata',()=>{v.src=url})
   await new Promise<void>((ok,no)=>{let idx=0,last=-1,token=0,broken=false,timer:ReturnType<typeof setTimeout>
     const clean=()=>{clearTimeout(timer);v.cancelVideoFrameCallback(token);v.onended=v.onerror=null;signal.removeEventListener('abort',abort)}
     const abort=()=>{clean();no(Error('轮廓视频中断或超时'))}
     const watch=()=>{clearTimeout(timer);timer=setTimeout(abort,20000)}
     const tick:VideoFrameRequestCallback=(_,m)=>{try{signal.throwIfAborted();watch();const t=m.mediaTime
       while(idx+1<frames.length&&Math.abs(frames[idx+1].t-t)<=Math.abs(frames[idx].t-t))idx++
       const f=frames[idx],upright=f&&(f.values.trunk??90)<18&&(f.values.hip??0)>=155
       // Lockout can last only a few frames. Sample the neutral template more
       // densely, using distinct media timestamps and the same mask checks.
       if(t-last>=(upright?.05:.16)){
         last=t;const row=f&&Math.abs(f.t-t)<.055&&f.people===1&&f.detectedPeople==null&&f.values.trunk!=null?masked(pose,surface,pixels(v),f,side):null
         if(row)rows.push({...row,t,breakBefore:broken});broken=!row
       }token=v.requestVideoFrameCallback(tick)
     }catch(e){clean();no(e)}}
     signal.addEventListener('abort',abort,{once:true});v.onended=()=>{clean();ok()};v.onerror=abort;watch();token=v.requestVideoFrameCallback(tick);v.playbackRate=1;v.play().catch(e=>{clean();no(e)})
   })
   return filterBackRows(rows)
 }finally{pose.close();v.pause();v.removeAttribute('src');v.load();v.remove()}
}
function angleOf(row:Back|null,base:number[]|null){
 if(!row||row.lean<18||!base)return null
 const ratio=netRatio(row,base)
 return Number.isFinite(ratio)?equivalentAngle(ratio):null
}
export function useBack(id:string|undefined,url:string|undefined,samplesKey:unknown,frames:Frame[],frame:Frame|undefined,side:number,allow:boolean,enabled:boolean){
 const [rows,set]=useState<Back[]>([]),[status,tell]=useState(''),latest=useRef(frames);latest.current=frames
 const ready=frames.some(f=>f.values.trunk!=null)
 useEffect(()=>{set([]);tell('');if(!id||!url||!enabled||!ready)return;const ctl=new AbortController()
   ;(async()=>{if(allow){const existing=await loadBack(id);if(existing){if(!ctl.signal.aborted){set(existing);tell('已恢复本机背侧轮廓')}return}}
     tell('正在本机核对背侧轮廓…');const result=await scanBack(url,latest.current,side,ctl.signal);ctl.signal.throwIfAborted();set(result)
     const stored=allow&&await storeBack(id,result);if(!ctl.signal.aborted)tell(stored?'背侧轮廓已缓存':'背侧轮廓仅在本次使用')
   })().catch(e=>{if(!ctl.signal.aborted)tell(`轮廓核对未完成：${e.message}`)});return()=>ctl.abort()
 },[id,url,side,ready,allow,enabled,samplesKey])
 const base=useMemo(()=>neutral(rows),[rows])
 const observations=useMemo(()=>rows.map(r=>({t:r.t,angle:angleOf(r,base),breakBefore:r.breakBefore})),[rows,base])
 const current=frame?.people===1&&frame.values.trunk!=null?backAt(rows,frame.t):null
 return {rows,base,current,status,observations,angle:(frame?.values.trunk??0)<18?null:angleOf(current,base)}
}
export type BackInspection=ReturnType<typeof useBack>
export const BackContext=createContext<{info:BackInspection;sideView:boolean}|null>(null)
export function BackTrace({back,duration,seek}:{back:BackInspection;duration:number;seek:(n:number)=>void}){
 const [open,toggle]=useState(false);const {base,angle,status,observations}=back
 let last=-1;const d=!open?'':observations.map(r=>{if(r.angle==null){last=-1;return ''}const cmd=r.breakBefore||r.t-last>.24?'M':'L';last=r.t;return `${cmd}${r.t/duration*600},${60-Math.min(60,r.angle/2)}`}).join(' ')
 return <div className="backTrace"><button onClick={()=>toggle(!open)}>腰背轮廓 {angle!=null?`≈${angle.toFixed(1)}°`:'—'} {open?'▴':'▾'}</button>{open&&<><small>{status}。{base?'已按九个截面的直立基线校准。':'无可靠直立基线，不报角度。'}直立或遮挡时留空。体表估计，不是腰椎角。</small>{base!=null&&<svg viewBox="0 0 600 65" aria-label="体表等效弧度变化" onClick={e=>{const b=e.currentTarget.getBoundingClientRect();seek((e.clientX-b.left)/b.width*duration)}}><path d={d} fill="none" stroke="#ffb483" strokeWidth="2"/></svg>}</>}</div>
}
