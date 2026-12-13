import {renderer,type ExportInput} from './export-render'
import {fps,layout,sampleCount,type Format} from './export-layout'
import {encodePlanes,supportsPlanes} from './export-planes'
import {vp8Muxer} from './export-webm'
export type {ExportInput,Format}
export type ExportResult={blob:Blob;ext:'mp4'|'webm';audio:boolean;fallback:boolean;detail:string;diskId?:string;diskUnconfirmed?:boolean}
type Progress=(percent:number,stage:string)=>void

function mediaEvent(v:HTMLMediaElement,event:string,signal:AbortSignal,run:()=>void){
  return new Promise<void>((resolve,reject)=>{
    signal.throwIfAborted()
    const clean=()=>{clearTimeout(timer);v.removeEventListener(event,ok);v.removeEventListener('error',bad);signal.removeEventListener('abort',bad)}
    const ok=()=>{clean();resolve()},bad=()=>{clean();reject(signal.aborted?signal.reason:Error(`画面解码失败或超时 (${event})`))}
    const timer=setTimeout(bad,20000)
    v.addEventListener(event,ok,{once:true});v.addEventListener('error',bad,{once:true});signal.addEventListener('abort',bad,{once:true})
    try{run()}catch(e){clean();reject(e)}
  })
}
async function localSource(url:string,signal:AbortSignal){
  const u=new URL(url,location.href)
  if(u.origin!==location.origin||!['blob:','http:','https:'].includes(u.protocol))throw Error('仅支持本机文件或同源素材')
  const res=await fetch(u,{signal,redirect:'error',mode:'same-origin'})
  if(!res.ok)throw Error(`无法读取本地素材 (${res.status})`)
  return res.blob()
}
function canPost(){
  const h=location.hostname.toLowerCase()
  return ['localhost','[::1]'].includes(h)||/^127(?:\.\d{1,3}){3}$/.test(h)
}
async function nativeAvailable(signal:AbortSignal){
  if(!canPost())return false
  const ctl=new AbortController(),cancel=()=>ctl.abort()
  signal.throwIfAborted();signal.addEventListener('abort',cancel,{once:true})
  const timer=setTimeout(cancel,2500)
  try{
    const r=await fetch('/api/media-capabilities',{signal:ctl.signal,mode:'same-origin',redirect:'error',cache:'no-store'})
    if(!r.ok)return false
    const caps=await r.json()
    return caps.exportVideo===true?(caps.overlayPlanes===1?'planes':'legacy'):false
  }catch{signal.throwIfAborted();return false}
  finally{clearTimeout(timer);signal.removeEventListener('abort',cancel)}
}
function bounded<T>(p:Promise<T>,signal:AbortSignal,ms:number){
  return new Promise<T>((resolve,reject)=>{
    signal.throwIfAborted()
    const clean=()=>{clearTimeout(timer);signal.removeEventListener('abort',abort)}
    const abort=()=>{clean();reject(signal.aborted?signal.reason:Error('浏览器播放或录制超时'))}
    const timer=setTimeout(abort,ms);signal.addEventListener('abort',abort,{once:true})
    p.then(v=>{clean();resolve(v)},e=>{clean();reject(e)})
  })
}
// Read the small MP4 metadata tree, never the (possibly huge) mdat.
async function mp4Tracks(file:Blob,signal:AbortSignal){
  const tracks:string[]=[]
  async function walk(lo:number,hi:number,level:number){
    for(let i=lo;i+8<=hi;){
      signal.throwIfAborted()
      const d=new DataView(await file.slice(i,i+20).arrayBuffer())
      let n=d.getUint32(0),head=8
      const tag=(off:number)=>String.fromCharCode(...new Uint8Array(d.buffer,off,4))
      const kind=tag(4)
      if(n===1){n=Number(d.getBigUint64(8));head=16}else if(!n)n=hi-i
      if(n<head||n>hi-i)throw Error('无效的 MP4 容器')
      if(kind===['moov','trak','mdia'][level])await walk(i+head,i+n,level+1)
      if(level===3&&kind==='hdlr'){
        const a=await file.slice(i+head+8,i+head+12).arrayBuffer()
        tracks.push(String.fromCharCode(...new Uint8Array(a)))
      }
      i+=n
    }
  }
  await walk(0,file.size,0)
  if(!tracks.includes('vide'))throw Error('本机服务未返回有效 MP4 视频')
  return tracks
}
type Composition=ReturnType<typeof renderer>

async function originalAudio(source:Blob,signal:AbortSignal){
  const audio=new Audio(),url=URL.createObjectURL(source)
  let context:AudioContext|undefined,dest:MediaStreamAudioDestinationNode|undefined
  const dispose=()=>{
    audio.pause();audio.removeAttribute('src');audio.load();URL.revokeObjectURL(url)
    dest?.stream.getTracks().forEach(t=>t.stop())
    if(context&&context.state!=='closed')void context.close().catch(()=>{})
  }
  try{
    audio.preload='auto'
    await mediaEvent(audio,'loadeddata',signal,()=>{audio.src=url})
    // Connecting a silent element to a stream destination creates an audio
    // track even for silent *video-only* media. Verify a source track first.
    const el=audio as HTMLAudioElement&{audioTracks?:{length:number};captureStream?:()=>MediaStream;mozHasAudio?:boolean}
    let hasAudio:boolean|undefined
    const signature=new Uint8Array(await source.slice(4,8).arrayBuffer())
    if(String.fromCharCode(...signature)==='ftyp')hasAudio=(await mp4Tracks(source,signal)).includes('soun')
    else if(el.audioTracks)hasAudio=el.audioTracks.length>0
    else if(el.mozHasAudio!=null)hasAudio=el.mozHasAudio
    else if(el.captureStream){
      const probe=el.captureStream();hasAudio=probe.getAudioTracks().length>0;probe.getTracks().forEach(t=>t.stop())
    }
    if(!hasAudio)throw Error(hasAudio===false?'未检测到可解码的原声音轨':'当前浏览器无法确认原声音轨')
    context=new AudioContext()
    const node=context.createMediaElementSource(audio);dest=context.createMediaStreamDestination();node.connect(dest)
    await bounded(context.resume(),signal,1500)
    return {audio,track:dest.stream.getAudioTracks()[0],dispose}
  }catch(e){dispose();throw e}
}
async function realtimeExport(comp:Composition,video:HTMLVideoElement,source:Blob,playable:Blob,duration:number,signal:AbortSignal,progress:Progress):Promise<ExportResult>{
  const output=document.createElement('canvas');output.width=comp.canvas.width;output.height=comp.canvas.height
  if(typeof MediaRecorder==='undefined'||!output.captureStream)throw Error('浏览器无 MediaRecorder 或画布录制接口')
  const ctx=output.getContext('2d',{alpha:false})!,stream=output.captureStream(fps)
  let sound:Awaited<ReturnType<typeof originalAudio>>|undefined,note='',rec:MediaRecorder|undefined
  const stop=()=>{video.pause();sound?.audio.pause();if(rec&&rec.state!=='inactive')rec.stop()}
  signal.addEventListener('abort',stop,{once:true})
  try{
    progress(0,'无可用本机封装服务，准备 MediaRecorder 和原声（请保持前台）')
    if(video.currentTime>.045)await mediaEvent(video,'seeked',signal,()=>{video.currentTime=0})
    for(const src of new Set([source,playable])){
      try{
        sound=await originalAudio(src,signal)
        // Check autoplay/decoder before selecting a recorder with audio.
        await bounded(sound.audio.play(),signal,2000);sound.audio.pause()
        await mediaEvent(sound.audio,'seeked',signal,()=>{sound!.audio.currentTime=0})
        note=src===source?'保留原声':'使用可播放副本的音轨';break
      }catch(e){signal.throwIfAborted();sound?.dispose();sound=undefined;note=(e as Error).message}
    }
    if(sound)stream.addTrack(sound.track)
    const choices=sound?['video/webm;codecs=vp8,opus','video/mp4','video/webm']:['video/webm;codecs=vp8','video/mp4','video/webm']
    const mimeType=choices.find(m=>MediaRecorder.isTypeSupported(m))
    if(!mimeType)throw Error('没有支持的实时录制容器')
    const recorder=new MediaRecorder(stream,{mimeType,videoBitsPerSecond:4_000_000,audioBitsPerSecond:128_000});rec=recorder
    const chunks:Blob[]=[];let failure:Error|undefined
    const done=new Promise<void>((ok,no)=>{
      recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)}
      recorder.onstop=()=>ok()
      recorder.onerror=()=>{failure=Error('实时录制失败');no(failure)}
    })
    void done.catch(()=>{})
    await comp.draw(video,0,signal);ctx.drawImage(comp.canvas,0,0)
    signal.throwIfAborted()
    const playing=Promise.all([video.play(),...(sound?[sound.audio.play()]:[])])
    recorder.start(1000)
    await bounded(playing,signal,5000)
    let last=-1,changed=performance.now(),next=changed
    while(!video.ended&&video.currentTime<duration){
      signal.throwIfAborted();if(failure)throw failure
      if(video.error)throw Error('实时录制时视频解码中断')
      if(sound?.audio.error)throw Error('实时录制时原声解码中断')
      const t=video.currentTime
      if(t!==last){last=t;changed=performance.now()}else if(performance.now()-changed>5000)throw Error('播放停滞，无法完成实时录制')
      if(sound&&!sound.audio.ended&&Math.abs(sound.audio.currentTime-t)>.16)sound.audio.currentTime=t
      await comp.draw(video,t,signal);ctx.drawImage(comp.canvas,0,0)
      progress(Math.min(99,Math.floor(100*t/duration)),`MediaRecorder 实时合成 · ${sound?note:'无音轨'} · ${t.toFixed(1)} s`)
      next=Math.max(next+1000/fps,performance.now())
      await new Promise(ok=>setTimeout(ok,Math.max(1,next-performance.now())))
    }
    signal.throwIfAborted();stop();await bounded(done,signal,5000)
    const actual=recorder.mimeType||mimeType,ext=actual.includes('mp4')?'mp4':'webm'
    const blob=new Blob(chunks,{type:actual})
    if(!blob.size)throw Error('实时录制未生成文件')
    progress(100,'实时导出完成')
    return {blob,ext,audio:!!sound,fallback:true,detail:`MediaRecorder 实时回退 · ${ext.toUpperCase()} · ${sound?note:`无音轨（${note}）`}；实际帧率随播放性能波动。`}
  }finally{signal.removeEventListener('abort',stop);stop();stream.getTracks().forEach(t=>t.stop());sound?.dispose()}
}
type Draw=(index:number)=>Promise<void>
async function encode(canvas:HTMLCanvasElement,count:number,draw:Draw,signal:AbortSignal){
  const config:VideoEncoderConfig={codec:'vp8',width:canvas.width,height:canvas.height,bitrate:4_000_000,framerate:fps,latencyMode:'quality'}
  if(typeof VideoEncoder!=='undefined'&&(await VideoEncoder.isConfigSupported(config).catch(()=>null))?.supported){
    const mux=vp8Muxer(canvas.width,canvas.height,count);let failure:Error|undefined,seen=0
    const enc=new VideoEncoder({output:c=>{try{mux.add(c);seen++}catch(e){failure=e as Error}},error:e=>{failure=e}})
    const close=()=>{if(enc.state!=='closed')enc.close()}
    signal.addEventListener('abort',close,{once:true})
    try{
      enc.configure(config)
      for(let i=0;i<count;i++){
        await draw(i);signal.throwIfAborted();if(failure)throw failure
        const ts=Math.round(i*1e6/fps),frame=new VideoFrame(canvas,{timestamp:ts,duration:Math.round((i+1)*1e6/fps)-ts})
        try{enc.encode(frame,{keyFrame:i%60===0})}finally{frame.close()}
        if(enc.encodeQueueSize>=8)await enc.flush()
      }
      await enc.flush();if(failure)throw failure
      if(seen!==count)throw Error('视频编码帧数不符')
      return {blob:mux.finish(),realtime:false,ext:'webm' as const}
    }finally{signal.removeEventListener('abort',close);close()}
  }
  if(typeof MediaRecorder==='undefined'||!canvas.captureStream)throw Error('当前浏览器无可用视频编码器，请使用新版 Edge 或 Chrome')
  const mimeType=['video/webm;codecs=vp8','video/webm','video/mp4'].find(m=>MediaRecorder.isTypeSupported(m))
  if(!mimeType)throw Error('浏览器不支持 WebM 或 MP4 编码')
  const stream=canvas.captureStream(0),track=stream.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack
  const stop=()=>stream.getTracks().forEach(t=>t.stop())
  try{
    const rec=new MediaRecorder(stream,{mimeType,videoBitsPerSecond:4_000_000}),chunks:Blob[]=[]
    let failed=false
    const done=new Promise<void>((resolve,reject)=>{
      rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)}
      rec.onstop=()=>resolve();rec.onerror=()=>{failed=true;reject(Error('浏览器实时录制失败'))}
    })
    void done.catch(()=>{})
    const finish=()=>{if(rec.state!=='inactive')rec.stop()}
    signal.addEventListener('abort',finish,{once:true})
    try{
      await draw(0);signal.throwIfAborted();rec.start()
      const start=performance.now()
      for(let i=0;i<count;i++){
        if(i)await draw(i)
        signal.throwIfAborted();if(failed)await done
        track.requestFrame()
        await new Promise(r=>setTimeout(r,Math.max(0,start+(i+1)*1000/fps-performance.now())))
      }
      finish();await done;signal.throwIfAborted()
      const actual=rec.mimeType||mimeType
      const blob=new Blob(chunks,{type:actual})
      if(!blob.size)throw Error('实时录制未生成画面')
      return {blob,realtime:true,ext:actual.includes('mp4')?'mp4' as const:'webm' as const}
    }finally{signal.removeEventListener('abort',finish);finish()}
  }finally{stop()}
}
export async function exportVideo(input:ExportInput,format:Format,signal:AbortSignal,onProgress:Progress=()=>{},persist=false):Promise<ExportResult>{
  signal.throwIfAborted()
  const count=sampleCount(input.duration)
  if(!(Number.isFinite(input.w)&&input.w>0&&Number.isFinite(input.h)&&input.h>0))throw Error('缺少视频尺寸')
  onProgress(0,'检查本机导出服务')
  let native=await nativeAvailable(signal)
  let prefetched:Blob|undefined,nativeError=''
  const post=async(form:FormData,realtime:boolean,detail:string):Promise<ExportResult>=>{
    if(!canPost())throw Error('当前不是回环地址，未发送视频')
    const headers:Record<string,string>=persist?{'X-Persist-Export':'1','X-Export-Metadata':encodeURIComponent(JSON.stringify({sourceName:input.name,exercise:input.settings.exercise,layout:format,alertCount:input.alerts.length}))}:{}
    const res=await fetch('/api/export-video',{method:'POST',headers,body:form,signal,mode:'same-origin',redirect:'error'})
    if(!res.ok){
      const json=await res.json().catch(()=>null)
      throw Error(json?.error||`本机服务不可用 (${res.status})`)
    }
    if(!res.headers.get('content-type')?.toLowerCase().startsWith('video/mp4'))throw Error('未连接本机 MP4 服务')
    const blob=await res.blob(),tracks=await mp4Tracks(blob,signal),audio=tracks.includes('soun')
    signal.throwIfAborted();onProgress(100,'导出完成')
    const diskId=res.headers.get('X-Export-Id')??undefined
    return {blob,ext:'mp4',audio,diskId,diskUnconfirmed:persist&&!diskId,fallback:realtime,detail:`MP4 / H.264 · ${audio?'原声音轨':'无音轨'} · ${detail}`}
  }
  const size=layout(format)
  if(native==='planes'&&await supportsPlanes(size.width,size.height)){
    const source=input.blob??(input.url?(prefetched=await localSource(input.url,signal)):undefined)
    if(!source?.size)throw Error('缺少可播放原片')
    if(count>180*fps)throw Error('视频超过 3 分钟')
    const comp=renderer(input,format,true)
    let posted=false
    try{
      const [color,alpha]=await encodePlanes(comp.canvas,comp.shot,count,i=>{
        comp.draw(null,i/fps,signal)
        onProgress(Math.round((i+1)*85/count),`绘制分析叠加层 ${i+1} / ${count}`)
      },signal)
      const form=new FormData()
      form.append('rendered',color,'overlayColor.webm');form.append('alpha',alpha,'overlayAlpha.webm')
      form.append('source',source,'source-video');form.append('shot',JSON.stringify(comp.shot))
      onProgress(86,'本机顺序解码原片、合成画面与原声')
      signal.throwIfAborted();posted=true
      return await post(form,false,'本机顺序合成')
    }catch(e){
      signal.throwIfAborted()
      if(posted&&persist)throw Error(`磁盘成品未获确认，请先刷新「已导出视频」核对，勿重复生成。${(e as Error).message}`)
      nativeError=(e as Error).message
      native=posted?false:'legacy'
    }
  }
  const playable=prefetched??(input.url?await localSource(input.url,signal):input.blob)
  if(!playable?.size)throw Error('缺少可播放原片')
  const source=input.blob??playable,video=document.createElement('video'),url=URL.createObjectURL(playable)
  video.muted=true;video.preload='auto';video.playsInline=true
  try{
    await mediaEvent(video,'loadeddata',signal,()=>{video.src=url})
    const comp=renderer(input,format)
    let offlineReason=''
    if(!native){
      try{
        const result=await realtimeExport(comp,video,source,playable,input.duration,signal,onProgress)
        return nativeError?{...result,detail:`${nativeError}。${result.detail}`}:result
      }
      catch(e){
        signal.throwIfAborted();offlineReason=`本机服务不可用，${(e as Error).message}`
        if(video.currentTime>.045)await mediaEvent(video,'seeked',signal,()=>{video.currentTime=0})
        onProgress(0,'实时录制不可用，改用逐帧无声导出')
      }
    }
    const rendered=await encode(comp.canvas,count,async i=>{
      signal.throwIfAborted()
      const t=i/fps
      if(i)await mediaEvent(video,'seeked',signal,()=>{video.currentTime=t})
      await comp.draw(video,t,signal)
      onProgress(Math.round((i+1)*94/count),`合成画面 ${i+1} / ${count}`)
    },signal)
    signal.throwIfAborted()
    if(!native){
      onProgress(100,'已生成无声回退文件')
      return {blob:rendered.blob,ext:rendered.ext,audio:false,fallback:true,detail:`${offlineReason}；${rendered.ext.toUpperCase()}（无音轨）。`}
    }
    onProgress(95,'本机封装 MP4、合并原声音轨')
    const rt=rendered.realtime?'MediaRecorder 实时回退；实际帧率可能波动。':''
    try{
      const form=new FormData()
      form.append('rendered',rendered.blob,`analysis.${rendered.ext}`);form.append('source',source,'source-video')
      return await post(form,rendered.realtime,rt||'逐帧合成')
    }catch(e){
      signal.throwIfAborted()
      if(persist)throw Error(`磁盘成品未获确认，请先刷新「已导出视频」核对，勿重复生成。${(e as Error).message}`)
      try{
        const result=await realtimeExport(comp,video,source,playable,input.duration,signal,onProgress)
        return {...result,detail:`${(e as Error).message}。${result.detail}`}
      }catch(err){
        signal.throwIfAborted();onProgress(100,'已生成无声回退文件')
        return {blob:rendered.blob,ext:rendered.ext,audio:false,fallback:true,detail:`${rt}${(e as Error).message}；${(err as Error).message}。已回退为 ${rendered.ext.toUpperCase()}（无音轨）。`}
      }
    }
  }finally{video.pause();video.removeAttribute('src');video.load();URL.revokeObjectURL(url)}
}
