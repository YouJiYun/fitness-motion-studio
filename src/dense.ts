import {visible,type Point,type Sample} from './engine'
export type Detailed={t:number;points:Point[]}
export type Box={x:number;y:number;w:number;h:number}
export async function wholebody(url:string,samples:Sample[],signal:AbortSignal,progress:(p:number)=>void,region?:Box,everySample=false){
  const worker=new Worker(new URL('./dense-worker.ts',import.meta.url),{type:'module'}),video=document.createElement('video');video.muted=true;video.preload='auto'
  const canvas=document.createElement('canvas');canvas.width=192;canvas.height=256
  const ctx=canvas.getContext('2d',{willReadFrequently:true})!,out:Detailed[]=[]
  let gate:import('@mediapipe/tasks-vision').PoseLandmarker|undefined
  const event=(name:string,act:()=>void)=>new Promise<void>((ok,no)=>{const end=()=>{clearTimeout(timer);video.removeEventListener(name,pass);video.removeEventListener('error',fail);signal.removeEventListener('abort',fail)},pass=()=>{end();ok()},fail=()=>{end();no(Error('已取消或无法解码帧'))},timer=setTimeout(fail,15000);signal.addEventListener('abort',fail,{once:true});video.addEventListener(name,pass);video.addEventListener('error',fail);act()})
  try{
    await event('loadeddata',()=>{video.src=url})
    const w=video.videoWidth,h=video.videoHeight
    const roi=document.createElement('canvas'),rc=roi.getContext('2d')!
    if(region){const {PoseLandmarker,FilesetResolver}=await import('@mediapipe/tasks-vision');gate=await PoseLandmarker.createFromOptions(await FilesetResolver.forVisionTasks('/runtime/wasm'),{baseOptions:{modelAssetPath:'/runtime/pose_landmarker_full.task'},runningMode:'IMAGE',numPoses:2});roi.width=256;roi.height=Math.max(32,Math.round(256*region.h*h/(region.w*w)))}
    let last=-1,previous:Point|undefined,locked=false
    for(const [index,s] of samples.entries()){
      signal.throwIfAborted();if(!everySample&&s.t-last<.18)continue;last=s.t;progress(Math.round(index/samples.length*100))
      const pts=s.points.filter(visible),box=region??(s.people===1&&pts.length>=8?{x:Math.min(...pts.map(p=>p.x)),y:Math.min(...pts.map(p=>p.y)),w:Math.max(...pts.map(p=>p.x))-Math.min(...pts.map(p=>p.x)),h:Math.max(...pts.map(p=>p.y))-Math.min(...pts.map(p=>p.y))}:undefined)
      if(!box||box.w*w<12||box.h*h<24){out.push({t:s.t,points:[]});continue}
      if(Math.abs(video.currentTime-s.t)>.0001)await event('seeked',()=>{video.currentTime=s.t})
      if(region&&gate){rc.drawImage(video,box.x*w,box.y*h,box.w*w,box.h*h,0,0,roi.width,roi.height);const candidates=gate.detect(roi).landmarks,hip=candidates[0]?.[23]
        if(candidates.length!==1||!visible(hip)||previous&&Math.hypot(hip.x-previous.x,hip.y-previous.y)>.2){out.push({t:s.t,points:[]});if(locked)break;continue}previous=hip;locked=true}
      const ch=1.25*Math.max(box.h*h,box.w*w*256/192),cw=ch*192/256,cx=(box.x+box.w/2)*w-cw/2,cy=(box.y+box.h/2)*h-ch/2
      ctx.fillStyle='black';ctx.fillRect(0,0,192,256);ctx.drawImage(video,-cx*192/cw,-cy*256/ch,w*192/cw,h*256/ch)
      const rgba=ctx.getImageData(0,0,192,256).data
      const points=await new Promise<number[][]>((ok,no)=>{const abort=()=>no(Error('已取消'));signal.addEventListener('abort',abort,{once:true});worker.onmessage=e=>{signal.removeEventListener('abort',abort);if(e.data.error)no(Error(e.data.error));else ok(e.data.points)};worker.onerror=e=>{signal.removeEventListener('abort',abort);no(Error(e.message))};worker.postMessage({rgba},[rgba.buffer])})
      out.push({t:s.t,points:points.map(([x,y,visibility])=>({x:(cx+x*cw)/w,y:(cy+y*ch)/h,visibility}))})
    }return out
  }finally{worker.terminate();gate?.close();video.removeAttribute('src');video.load()}
}
