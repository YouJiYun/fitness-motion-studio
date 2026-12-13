import type {Sample} from './engine'

export async function analyze(url:string,signal:AbortSignal,progress:(percent:number,label:string)=>void,fastMotion=false){
  const {FilesetResolver,PoseLandmarker}=await import('@mediapipe/tasks-vision')
  signal.throwIfAborted()
  progress(0,'加载本地姿态模型')
  const files=await FilesetResolver.forVisionTasks('/runtime/wasm')
  signal.throwIfAborted()
  const response=await fetch('/runtime/pose_landmarker_full.task',{signal,cache:'reload'})
  if(!response.ok)throw new Error(`模型加载失败 (${response.status})`)
  const modelAssetBuffer=new Uint8Array(await response.arrayBuffer())
  signal.throwIfAborted()
  const model=await PoseLandmarker.createFromOptions(files,{baseOptions:{modelAssetBuffer,delegate:'CPU'},runningMode:'VIDEO',numPoses:2,outputSegmentationMasks:false})
  const v=document.createElement('video');v.muted=true;v.playsInline=true;v.preload='auto'
  Object.assign(v.style,{position:'fixed',width:'2px',height:'2px',left:'0',bottom:'0',opacity:'0.01',pointerEvents:'none'})
  document.body.append(v)
  let token=0
  try{
    signal.throwIfAborted()
    if(typeof v.requestVideoFrameCallback!=='function')throw new Error('浏览器不支持视频帧时间戳，请使用新版 Chrome、Edge 或 Safari。')
    return await new Promise<Sample[]>((resolve,reject)=>{
      const samples:Sample[]=[]
      let timeout:ReturnType<typeof setTimeout>
      const cleanup=()=>{clearTimeout(timeout);signal.removeEventListener('abort',abort);v.onended=v.onerror=v.onloadedmetadata=null;v.cancelVideoFrameCallback(token)}
      const fail=(e:unknown)=>{cleanup();reject(e)}
      const abort=()=>fail(new DOMException('已取消','AbortError'))
      const watchdog=()=>{clearTimeout(timeout);timeout=setTimeout(()=>fail(new Error('视频解码超时。请保持页面在前台，或转码为 MP4 后重试。')),20000)}
      const next:VideoFrameRequestCallback=(_,meta)=>{
        try{
          watchdog()
          const t=meta.mediaTime
          if(!samples.length||t-samples.at(-1)!.t>=(fastMotion?.015:.04)){
            const result=model.detectForVideo(v,t*1000)
            const points=result.landmarks[0]?.map(({x,y,visibility})=>({x,y,visibility}))??[]
            for(let j=27;j<points.length;j++){
              const p=points[j],ankle=points[j%2?27:28],knee=points[j%2?25:26]
              const d=(a:typeof p,b:typeof p)=>Math.hypot((a.x-b.x)*v.videoWidth,(a.y-b.y)*v.videoHeight)
              if(!Number.isFinite(p.x+p.y+p.visibility)||p.x<0||p.y<0||p.x>1||p.y>1||(j>28&&d(p,ankle)>d(knee,ankle)*.95))p.visibility=0
            }
            samples.push({t,people:result.landmarks.length,points,world:result.worldLandmarks[0]?.map(({x,y,z,visibility})=>({x,y,z,visibility}))})
            progress(Math.min(99,Math.floor(t/v.duration*100)),'逐帧识别中')
          }
          token=v.requestVideoFrameCallback(next)
        }catch(e){fail(e)}
      }
      signal.addEventListener('abort',abort,{once:true});watchdog()
      v.onerror=()=>fail(new Error('视频无法解码，请使用浏览器支持的 MP4 或 WebM。'))
      v.onended=()=>{if(!samples.length){fail(new Error('视频没有可解码的画面帧；请先做本机兼容转换。'));return}cleanup();resolve(samples)}
      v.onloadedmetadata=()=>{
        if(!v.videoWidth||!v.videoHeight){fail(new Error('只有时长，没有可解码的视频画面。'));return}
        if(!Number.isFinite(v.duration)||v.duration>180||v.duration<=0){fail(new Error('请选择时长可读取、3 分钟以内的视频。'));return}
        v.playbackRate=fastMotion?.35:.75;token=v.requestVideoFrameCallback(next);v.play().catch(fail)
      }
      v.src=url
    })
  }finally{v.pause();v.removeAttribute('src');v.load();v.remove();model.close()}
}
