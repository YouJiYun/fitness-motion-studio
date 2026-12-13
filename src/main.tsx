import {Component,type ReactNode,useCallback,useEffect,useMemo,useRef,useState} from 'react'
import {createRoot} from 'react-dom/client'
import {Activity, ArrowRight, BookOpen, Check, ChevronDown, ChevronRight, Clapperboard, Crosshair, Dumbbell, Film, FolderOpen, Play, ShieldCheck, SlidersHorizontal, Trash2, Video, X} from 'lucide-react'
import {ScanLine as ScanIcon} from 'lucide-react'
import {nativeReady} from './native-ready'
import {nativeTranscode} from './media-client'
import {Transport} from './transport'
import {ExportLibrary,useExportLibrary} from './export-library'
import { chooseSide, defaults, measure, metrics, phase, report, segment,rejectSpikes, type Metric, type Report, type Rep, type Sample, type Settings } from './engine'
import {analyze} from './inference'
import {Plot,Skeleton} from './visual'
import {Editor,exNames,ReportActions,ReportView,sec} from './review'
import {saveVideo,readVideo,readPlayback,savePlayback,listVideos,contentId,readReview,saveReview,type Mark,type Review} from './device'
import {World,hasWorld} from './visual'
import {Signals} from './joints'
import {DetailView} from './detail-view'
import {reconstruct} from './occlusion'
import {playbackFrame} from './playback'
import {BackContext,useBack} from './back-review'
import {backAt,withTrunk} from './trunk'
import {BarTrail,useBarTrack} from './bar-track-view'
import {buildAlerts} from './alerts'
import {AlertHud,AlertPanel} from './alert-view'
import {upgradeSettings,upgradeReport} from './engine'
import {readDense} from './device'
import type {Detailed} from './dense'
import {useTracking} from './tracking'
import {Rail,useVideoShelf} from './rail'
import {ExportPanel} from './export-panel'
import {openExportDirectory} from './export-folder'
import {activeVideoKey,chooseSavedVideo} from './video-selection'
import './workspace.css'

const storage='hengdong.history.v1'
class ExportBoundary extends Component<{children:ReactNode},{error:boolean}>{
  state={error:false}
  static getDerivedStateFromError(){return {error:true}}
  render(){return this.state.error?<p role="alert">导出面板未能显示。请关闭后重试；已保存的成品仍可从左栏打开。</p>:this.props.children}
}
type Clip={url:string;name:string;id:string;date:string;blob:Blob;allowCache:boolean;derived?:Blob;route?:string}
function App(){
  const library=useExportLibrary(),shelf=useVideoShelf(),restored=useRef(false)
  const [tab,setTab]=useState('studio'),[settings,setSettings]=useState<Settings>(defaults),[clip,setClip]=useState<Clip|null>(null)
  const [archive,setArchive]=useState<'videos'|'reports'>('videos')
  const [dock,setDock]=useState<'issues'|'reps'|'settings'>('issues'),[exportOpen,setExportOpen]=useState(false),[playing,setPlaying]=useState(false)
  const [meta,setMeta]=useState({w:0,h:0,d:0}),[time,setTime]=useState(0),[speed,setSpeed]=useState(1),[overlay,setOverlay]=useState(true)
  const [samples,setSamples]=useState<Sample[]|null>(null),[busy,setBusy]=useState(false),[pct,setPct]=useState(0),[label,setLabel]=useState('')
  const [err,setErr]=useState(''),[note,setNote]=useState(''),[manual,setManual]=useState<Rep[]|null>(null),[picked,setMetric]=useState<Metric>('knee')
  const [history,setHistory]=useState<Report[]>([]),[historyId,setHistoryId]=useState(''),[guide,setGuide]=useState(false)
  useEffect(()=>{
    if(!note||!/^(已恢复|已保存|识别完成|已删除)/.test(note))return
    const timer=setTimeout(()=>setNote(''),4500);return()=>clearTimeout(timer)
  },[note])
  useEffect(()=>{
    if(!exportOpen&&!guide)return
    const onKey=(e:KeyboardEvent)=>{if(e.key==='Escape'){setGuide(false);setExportOpen(false);return}
      if(e.key==='Tab'){const elements=Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"] :is(button,input,select,a[href]):not(:disabled)'));if(!elements.length)return
        const first=elements[0],last=elements.at(-1)!;if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus()}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus()}}
    }
    document.addEventListener('keydown',onKey);return()=>document.removeEventListener('keydown',onKey)
  },[guide,exportOpen])
  const input=useRef<HTMLInputElement>(null),video=useRef<HTMLVideoElement|null>(null),job=useRef<AbortController|null>(null)
  const [player,setPlayer]=useState<HTMLVideoElement|null>(null)
  const bindVideo=useCallback((el:HTMLVideoElement|null)=>{video.current=el;setPlayer(el)},[])
  const worker=useRef<Worker|null>(null),[converting,setConverting]=useState(false),[decodeError,setDecodeError]=useState(false),[privateMode,setPrivate]=useState(()=>{try{return localStorage.getItem('hengdong.private')==='yes'}catch{return true}})
  const nativeJob=useRef<AbortController|null>(null),[convertLabel,routeLabel]=useState(''),[compatStored,setCompatStored]=useState(false)
  const currentId=useRef(''),[saveState,saved]=useState('')
  const [marks,setMarks]=useState<Mark[]>([]),[snapshot,setSnapshot]=useState<Rep[]|null>(null),[reviewStatus,reviewSaved]=useState(''),[originHint,setOriginHint]=useState('')
  const previousPose=useRef<Sample[]|null>(null),saveQueue=useRef(Promise.resolve()),[retry,bump]=useState(0)
  const openSeq=useRef(0),cacheAttempt=useRef<Blob|null>(null),privacyRef=useRef(privateMode)
  privacyRef.current=privateMode
  async function cacheDecoded(c:Clip){if(!c.derived||!c.allowCache||privacyRef.current||cacheAttempt.current===c.derived)return
    cacheAttempt.current=c.derived
    try{const stored=await savePlayback(c.id,c.derived);if(stored&&currentId.current===c.id){setCompatStored(true);setNote('兼容版本已保存，再次打开无需转码。')}}
    catch{if(currentId.current===c.id)setNote('兼容版本未能保存（可能空间不足）。本次仍可播放，下次可能需要重新转换。')}
  }
  function privacy(v:boolean){setPrivate(v);try{localStorage.setItem('hengdong.private',v?'yes':'no')}catch{setNote('存储不可用，本次选择无法跨刷新保留。')}}
  function persist(id:string,name:string,blob:Blob,date:string){saved('正在保存…')
    saveQueue.current=saveQueue.current.then(()=>saveVideo({id,name,size:blob.size,date,type:blob.type,blob})).then(()=>{window.dispatchEvent(new Event('shelf-changed'));if(currentId.current===id)saved('已保存到本机')}).catch(()=>{if(currentId.current===id)saved('保存失败：请检查空间或存储权限。')})
    return saveQueue.current
  }
  const [split,setSplit]=useState(false),[conversionPct,conversionProgress]=useState(0),attempted=useRef('')
  function refreshHistory(){try{const data=JSON.parse(localStorage.getItem(storage)??'[]');if(!Array.isArray(data)||!data.every(r=>['1.0','1.1','1.2','1.3','1.4'].includes(r.version)&&Array.isArray(r.repetitions)&&r.settings))throw Error();setHistory(data.map(upgradeReport))}catch{setNote('归档报告不可读取；可使用 JSON 导出。')}}
  useEffect(refreshHistory,[])
  useEffect(()=>()=>{if(clip)URL.revokeObjectURL(clip.url)},[clip])
  useEffect(()=>()=>job.current?.abort(),[])
  useEffect(()=>()=>worker.current?.terminate(),[])
  useEffect(()=>()=>nativeJob.current?.abort(),[])
  useEffect(()=>{
    const v=video.current;if(!v||!clip||tab!=='studio')return
    let token=0,done=false,probed=false
    setDecodeError(false)
    const fail=()=>{if(done)return;done=true;setDecodeError(true);setMeta({w:0,h:0,d:0})}
    const timer=setTimeout(()=>{if(!done)fail()},15000)
    const check=(presented=false)=>{
      if(done||v.readyState<2)return
      if(!v.videoWidth||!v.videoHeight){fail();return}
      if(!Number.isFinite(v.duration)||v.duration>180||v.duration<=0){done=true;setErr('请选择不超过 3 分钟且有可读取时长的视频。');return}
      if(!presented&&!nativeReady(v)){if(!probed&&!v.currentTime){probed=true;v.currentTime=Math.min(.01,v.duration/2)}return}
      done=true;setMeta({w:v.videoWidth,h:v.videoHeight,d:v.duration});void cacheDecoded(clip)
    }
    const onData=()=>check()
    v.addEventListener('loadeddata',onData);v.addEventListener('seeked',onData);v.addEventListener('error',fail);if(v.error)fail();else check()
    if(typeof v.requestVideoFrameCallback==='function')token=v.requestVideoFrameCallback(()=>check(true))
    return ()=>{clearTimeout(timer);v.removeEventListener('loadeddata',onData);v.removeEventListener('seeked',onData);v.removeEventListener('error',fail);if(token)v.cancelVideoFrameCallback(token)}
  },[clip,tab])
  useEffect(()=>{if(!clip||tab!=='studio')return;let raf=0;const tick=()=>{if(video.current)setTime(video.current.currentTime);raf=requestAnimationFrame(tick)};raf=requestAnimationFrame(tick);return()=>cancelAnimationFrame(raf)},[clip,tab])
  const side=useMemo(()=>chooseSide(samples??[]),[samples])
  const [completion,setCompletion]=useState(true),[fine,setFine]=useState<Detailed[]>([])
  useEffect(()=>{let alive=true;setFine([]);if(!clip?.allowCache)return
    const load=()=>readDense(clip.id).then(b=>{if(alive)setFine(b?.tracks.find(t=>t.key==='single')?.rows??[])}).catch(()=>{if(alive)setFine([])})
    void load();window.addEventListener('dense-saved',load);return()=>{alive=false;window.removeEventListener('dense-saved',load)}
  },[clip?.id,clip?.allowCache])
  const poseFrames=useMemo(()=>{let s=rejectSpikes(samples??[]);if(completion&&settings.view==='side')s=reconstruct(s,meta.w,meta.h,side,settings.exercise,fine);return s.map(s=>measure(s,meta.w,meta.h,settings.view,side))},[samples,meta.w,meta.h,settings.view,settings.exercise,side,completion,fine])
  const auto=useMemo(()=>segment(poseFrames,settings.exercise,settings.view),[poseFrames,settings.exercise,settings.view]),reps=manual??(snapshot?.length?snapshot:auto)
  useEffect(()=>{
    if(!clip||(!samples&&!marks.length&&!previousPose.current)||!meta.d||!clip.allowCache||privateMode)return
    const state:Review={schema:1,model:'MediaPipe Pose Landmarker Full (float16/1)',settings,samples:samples??[],manual,segments:reps,marks,updated:new Date().toISOString(),assumption:originHint}
    reviewSaved('正在保存复盘…')
    saveQueue.current=saveQueue.current.then(async()=>{
      const changed=previousPose.current!==samples,stored=await saveReview(clip.id,state,!samples||changed)
      if(stored&&changed)window.dispatchEvent(new Event('shelf-changed'))
      if(currentId.current!==clip.id)return
      if(!stored){reviewSaved('复盘保存失败：请确认原片已保存到本机。');return}
      previousPose.current=state.samples;reviewSaved('完整复盘已保存到本机')
    }).catch(()=>{if(currentId.current===clip.id)reviewSaved('复盘保存失败，请检查存储空间并重试。')})
  },[clip?.id,meta.d,settings,samples,manual,reps,marks,privateMode,saveState,retry,originHint])
  const rawFrame=useMemo(()=>playbackFrame(poseFrames,time,meta.w,meta.h,settings.view,side,completion),[poseFrames,time,meta.w,meta.h,settings.view,side,completion])
  const back=useBack(clip?.id,clip?.url,samples,poseFrames,rawFrame,side,video.current,!!clip?.allowCache&&!privateMode,settings.view==='side')
  const frames=useMemo(()=>poseFrames.map(f=>withTrunk(f,meta.w,meta.h,side,backAt(back.rows,f.t),back.base)),[poseFrames,meta.w,meta.h,side,back.rows,back.base])
  const frame=useMemo(()=>rawFrame&&withTrunk(rawFrame,meta.w,meta.h,side,backAt(back.rows,rawFrame.t)??(back.current?.method==='mask'?back.current:null),back.base),[rawFrame,meta.w,meta.h,side,back.rows,back.current,back.base])
  const [trailOn,setTrailOn]=useState(true)
  const track=useBarTrack(clip?.id,clip?.url,poseFrames,marks,!!clip?.allowCache&&!privateMode,!!meta.d&&(marks.length>0||settings.exercise!=='squat'&&settings.view==='side'&&poseFrames.length>0))
  const alerts=useMemo(()=>buildAlerts(frames,reps,settings.exercise,settings.view,side,meta.w,meta.h,track.points,back.rows.map(r=>({t:r.t,angle:back.base==null?null:4*Math.atan(2*Math.max(0,r.ratio-back.base))*180/Math.PI}))),[frames,reps,settings.exercise,settings.view,side,meta.w,meta.h,track.points,back.rows,back.base])
  const hot=alerts.filter(a=>time>=a.start&&time<=a.end).map(a=>a.joint).join('/')
  const checkedScope=useMemo(()=>{
    const times=settings.view==='front'&&settings.exercise==='squat'?frames.filter(f=>f.values.width!=null&&f.people===1&&f.detectedPeople==null).map(f=>f.t):back.base!=null?back.rows.filter(r=>r.method==='mask').map(r=>r.t):[]
    const gap=settings.view==='front'?.12:.24
    const ok=times.some((t,i)=>i>=2&&t-times[i-2]>=.10&&t-times[i-1]<=gap&&times[i-1]-times[i-2]<=gap)
    return ok?(settings.view==='front'?'有证据的正面膝距样本':'有证据的侧面体表曲线采样'):''
  },[frames,settings.view,settings.exercise,back.rows,back.base])
  function inspectAlert(t:number){video.current?.pause();setSpeed(.25);if(video.current)video.current.playbackRate=.25;seek(t);requestAnimationFrame(()=>{const stage=video.current?.closest('.stage'),box=stage?.getBoundingClientRect();if(box&&(box.top<0||box.bottom>innerHeight))stage!.scrollIntoView({block:'center',behavior:'smooth'})})}
  const result=useMemo(()=>clip&&samples?report(clip.id,clip.name,clip.date,settings,frames,reps,meta.d,side,back.base==null?[]:back.rows.map(r=>({t:r.t,angle:4*Math.atan(2*Math.max(0,r.ratio-back.base!))*180/Math.PI}))):null,[clip,samples,settings,frames,reps,meta.d,side,back.rows,back.base])
  const ranges=useMemo(()=>{const out:{start:number;end:number}[]=[];let last=false;for(const f of frames){if(hasWorld(f)){const r=out.at(-1);if(last&&r&&f.t-r.end<=.11)r.end=f.t;else out.push({start:f.t,end:f.t});last=true}else last=false}return out},[frames])
  const valid=useMemo(()=>frames.filter(f=>hasWorld(f)),[frames])
  const nearest=()=>valid.reduce<typeof frame>((best,f)=>!best||Math.abs(f.t-time)<Math.abs(best.t-time)?f:best,undefined)
  const jump=()=>{const dest=nearest();if(dest){video.current?.pause();seek(dest.t)}}
  const [upper,setUpper]=useState(false)
  const calibration=useTracking({sourceKey:tab==='studio'?clip?.url:undefined,video:player,frame,time,marks,onMarks:setMarks,fix:correct})
  const why=!clip?'尚未导入视频':busy?`正在识别 · ${pct}%`:err&&!samples?err:!samples?'尚未分析这段视频':!valid.length?'整段没有可显示的三维骨架，请使用全身清晰的单人视频。':!frame?'当前位置没有临近的姿态采样':frame.people>1?'当前画面有多人，无法确定目标':frame.people===0?'当前帧未检出人物':'当前帧关节遮挡或三维证据不足'
  const options:Metric[]=settings.view==='side'?['knee','hip','trunk','depth']:['width','offset'],metric=options.includes(picked)?picked:options[0]
  const active=reps.find(r=>time>=r.start&&time<=r.end)
  const historic=history.find(r=>r.id===historyId)
  const clean=settings.exercise==='powerClean'
  function update<K extends keyof Settings>(k:K,v:Settings[K]){setSettings(s=>({...s,[k]:v}));if(k==='view'||k==='exercise'){setManual(null);setSnapshot(null);setOriginHint('')}}
  function stopConvert(){nativeJob.current?.abort();nativeJob.current=null;worker.current?.terminate();worker.current=null;setConverting(false)}
  function cancel(){job.current?.abort();job.current=null;stopConvert();setBusy(false);setDecodeError(false)}
  async function openSaved(entry:NonNullable<typeof shelf.items>[number],automatic=false){
    const seq=++openSeq.current
    try{const b=await readVideo(entry.id);if(seq!==openSeq.current||automatic&&privacyRef.current)return
      if(!b)throw Error();await file(new File([b],entry.name,{type:entry.type}),entry.id,automatic)
    }catch{if(seq===openSeq.current)setErr('该素材无法打开，请重新选择视频或检查本机存储。')}
  }
  useEffect(()=>{
    if(restored.current||shelf.items===null)return
    restored.current=true
    let active=null
    try{active=localStorage.getItem(activeVideoKey)}catch{setNote('无法读取上次选择，将使用最近保存的素材。')}
    const target=chooseSavedVideo(shelf.items,active)
    if(!privateMode&&!openSeq.current&&target)void openSaved(target,true)
  },[shelf.items,privateMode])
  async function file(f?:File,savedId?:string,automatic=false){if(!f)return;const seq=++openSeq.current;setTab('studio')
    if(savedId===currentId.current&&clip&&savedId)return
    if(!f.type.startsWith('video/')&&!/\.(mp4|mov|webm|m4v|ogv|mkv|avi|ts|mts|m2ts|flv|wmv|mpg|mpeg|3gp)$/i.test(f.name)){setErr('无法读取此格式。请选择视频文件。');return}
    let id=savedId??crypto.randomUUID(),cached:Blob|undefined,recovered:Review|undefined,existing=!!savedId,warning=''
    if(savedId||!privateMode){try{
      if(!savedId){const hash=await contentId(f);id=hash
        await saveQueue.current;const entries=await listVideos();existing=entries.some(e=>e.id===hash)
        if(!existing)for(const e of entries.filter(e=>!e.id.startsWith('sha256-')&&e.name===f.name&&e.size===f.size)){const old=await readVideo(e.id);if(old&&await contentId(old)===hash){id=e.id;existing=true;break}}
      }
      if(existing){await saveQueue.current;cached=await readPlayback(id);recovered=await readReview(id);if(recovered)recovered.settings=upgradeSettings(recovered.settings)}
    }catch{warning='兼容缓存不可读取，已改用原件。'}}
    if(seq!==openSeq.current||automatic&&privacyRef.current)return
    if(id===currentId.current&&clip&&existing)return
    cancel();setErr('');setNote(warning||(recovered?(recovered.samples.length?`已恢复 ${recovered.samples.length} 个姿态采样，无需重新分析。`:'已恢复像素标记。'):cached?'正在使用已保存的兼容版本。':''));setSamples(recovered?.samples.length?recovered.samples:null);previousPose.current=recovered?.samples??null;setManual(recovered?.manual??null);setSnapshot(recovered?.segments??null);setMarks(recovered?.marks??[]);setSettings(recovered?.settings??defaults);setOriginHint(recovered?.assumption??'');reviewSaved(recovered?'已恢复本机复盘':'');setMeta({w:0,h:0,d:0});setTime(0);setSpeed(1)
    const date=new Date().toISOString();currentId.current=id;attempted.current='';cacheAttempt.current=null;setCompatStored(false)
    setClip({url:URL.createObjectURL(cached??f),name:f.name,id,date,blob:f,allowCache:!privateMode,route:cached?'本机缓存直读':undefined});setDock(recovered?'issues':'settings');setPlaying(false)
    if(!privacyRef.current)try{localStorage.setItem(activeVideoKey,id)}catch{setNote('无法记住当前素材；本次仍可复盘。')}
    if(existing)saved('已保存到本机');else if(privateMode)saved('仅本次，未保存');else void persist(id,f.name,f,date)
  }
  async function convert(){
    if(!clip?.blob||worker.current||nativeJob.current)return
    if(clip.blob.size>200*1024*1024){setErr('此文件超过 200 MB，请使用本机 HandBrake 转为 H.264 MP4。');return}
    setErr('');setConverting(true);conversionProgress(0);const started=performance.now(),ctl=new AbortController();nativeJob.current=ctl
    if(['localhost','[::1]','127.0.0.1'].includes(location.hostname)){
      routeLabel('正在使用本机多线程转码')
      try{
        const out=await nativeTranscode(clip.blob,ctl.signal)
        if(ctl.signal.aborted||currentId.current!==clip.id)return
        nativeJob.current=null;setConverting(false);setDecodeError(false)
        setClip({...clip,url:URL.createObjectURL(out),derived:out,route:`本机多线程转码 · ${((performance.now()-started)/1000).toFixed(1)} s`});return
      }catch(e){if(ctl.signal.aborted)return;setNote(`本机高速通道不可用，改用浏览器兼容转换。${e instanceof Error?e.message:''}`)}
    }
    if(ctl.signal.aborted||currentId.current!==clip.id)return
    nativeJob.current=null;routeLabel('正在使用浏览器兼容转换')
    const w=new Worker('/convert-worker.js?audio=v2');worker.current=w
    const finish=()=>{w.terminate();worker.current=null;setConverting(false)}
    w.onerror=()=>{finish();setErr('本机转换器未能运行。可用本机 HandBrake 的 Fast 720p30 / H.264 预设后重新导入。')}
    w.onmessage=e=>{if(worker.current!==w)return;if(typeof e.data.progress==='number'){conversionProgress(e.data.progress);return}finish();if(e.data.error){setErr(`内置兼容解码失败：${e.data.error} 请检查原片是否损坏、加密或超过设备内存。`);return}
      const b=new File([e.data.out],clip.name.replace(/\.[^.]+$/,'')+'-兼容.mp4',{type:'video/mp4'})
      setDecodeError(false);setClip({...clip,url:URL.createObjectURL(b),derived:b,route:`浏览器兼容转码 · ${((performance.now()-started)/1000).toFixed(1)} s`});setNote('已为当前播放生成兼容副本，未改动原件。')}
    w.postMessage(clip.blob)
  }
  useEffect(()=>{if(decodeError&&clip?.blob&&attempted.current!==clip.id){attempted.current=clip.id;convert()}},[decodeError,clip])
  function go(t:string){if(t!==tab){openSeq.current++;video.current?.pause();setPlaying(false)}setTab(t);if(t==='exports')void library.refresh();window.scrollTo(0,0)}
  function correct(t:number,i:number,x:number,y:number){const target=samples?.filter(f=>f.people===1&&Math.abs(f.t-t)<=.3).reduce<Sample|undefined>((best,f)=>!best||Math.abs(f.t-t)<Math.abs(best.t-t)?f:best,undefined);if(!target){setNote('此时没有可人工校正的原采样。');return false}seek(target.t);if(Math.abs(target.t-t)>.004){setNote('已定位至最近真实采样，请对准当前画面再点一次。');return false}setSamples(s=>s?.map(f=>f.t!==target.t?f:{...f,points:f.points.map((p,j)=>j===i?{x,y,visibility:1,manual:true}:p)})??null);return true}
  async function run(){if(!clip||!meta.d||job.current)return false;cancel();const ctl=new AbortController();job.current=ctl;setBusy(true);setErr('');setNote('');setLabel('正在准备模型');setPct(0);video.current?.pause()
    try{const data=await analyze(clip.url,ctl.signal,(p,l)=>{if(!ctl.signal.aborted){setPct(p);setLabel(l)}},clean);if(ctl.signal.aborted)return false
      if(!data.some(f=>f.people>0)){setErr('未检测到人物。请确认全身清晰入镜，然后重试。');return false}
      if(clip.allowCache&&!privacyRef.current){
        setLabel('正在保存姿态到本机')
        const state:Review={schema:1,model:'MediaPipe Pose Landmarker Full (float16/1)',settings,samples:data,manual,segments:[],marks,updated:new Date().toISOString(),assumption:originHint}
        saveQueue.current=saveQueue.current.then(async()=>{
          if(!await saveReview(clip.id,state,true))throw Error()
          if(currentId.current===clip.id)previousPose.current=data
          window.dispatchEvent(new Event('shelf-changed'))
        }).catch(()=>{if(currentId.current===clip.id)reviewSaved('复盘保存失败，请检查原件与存储空间。')})
        await saveQueue.current
        if(ctl.signal.aborted)return false
      }
      setSamples(data);setSnapshot(null);setDock('issues');setNote(data.some(f=>f.people===1)?'识别完成，可播放视频并点击证据时间复核。':'仅检测到多人帧，快速模式不选主角。可在「精细二维」框选固定区域后运行。')
      return true
    }catch(e){if(!ctl.signal.aborted)setErr(`分析失败：${e instanceof Error?e.message:String(e)}。可检查本地模型资源后重试。`);return false}finally{if(job.current===ctl){job.current=null;setBusy(false)}}
  }
  function seek(t:number){if(video.current){video.current.currentTime=t;setTime(t)}}
  function step(next:boolean){video.current?.pause();const f=next?frames.find(f=>f.t>time+.003):frames.filter(f=>f.t<time-.003).at(-1);if(f)seek(f.t)}
  function store(items:Report[],msg:string){try{localStorage.setItem(storage,JSON.stringify(items));setHistory(items);setNote(msg)}catch{setNote('无法写入本地历史；请使用导出 JSON 保留报告。')}}
  function save(r:Report){if(privateMode){setNote('隐私模式不会保存报告。');return}store([r,...history.filter(x=>x.id!==r.id)],'已归档评估报告。')}
  const showLibrary=()=>{setExportOpen(false);setArchive('videos');go('exports')}
  function focusShelf(){setExportOpen(false);requestAnimationFrame(()=>{const shelf=document.querySelector<HTMLDetailsElement>('.rail details');if(shelf)shelf.open=true;shelf?.querySelector<HTMLButtonElement>('.importVideo')?.focus()})}
  return <BackContext.Provider value={{info:back,sideView:settings.view==='side'}}><Rail shelf={shelf} importVideo={()=>input.current?.click()} onDropVideo={f=>void file(f)} privateMode={privateMode} onPrivacy={privacy} exportCount={library.status==='ready'?library.items.length+history.length:null} tab={tab} go={go} clip={clip} open={openSaved} notify={setNote} deleted={id=>{if(id===currentId.current)saved('已从本机视频移除')}}/>
    <main><div className="topBar"><div className="sourceTitle"><h1 title={tab==='studio'?clip?.name:undefined}>{tab==='exports'?'成品与归档':clip?.name??'动作复盘台'}</h1><div className="sourceMeta">{tab==='exports'?<span>{library.items.length} 个合成视频 · {history.length} 份评估报告</span>:meta.d>0?<><span>{meta.w} × {meta.h}</span><span>{meta.d.toFixed(2)} s</span><span className="decodeChip">{clip?.route??'原生直读 · 无需转码'}{compatStored?' · 已缓存':''}</span><span>{privateMode||!clip?.allowCache?'仅本次':samples?reviewStatus||'正在保存复盘':saveState}</span></>:<span>{clip?(converting?convertLabel:'正在读取素材'):'从训练素材库选择原片'}</span>}</div></div>
      <div className="topActions">{tab==='studio'?<><button className="exportAction" onClick={()=>{video.current?.pause();setExportOpen(true)}}><Video size={16}/>导出复盘视频</button><button className="guide" onClick={()=>setGuide(true)} aria-label="拍摄指南" title="拍摄指南"><BookOpen size={16}/></button></>:<><button onClick={()=>void openExportDirectory().then(()=>setNote('已请求打开导出文件夹。')).catch(e=>setNote(String(e)))}><FolderOpen size={15}/>打开导出文件夹</button><button onClick={()=>{refreshHistory();void library.refresh()}}>刷新</button></>}</div></div>
    <input ref={input} className="hidden" aria-label="选择训练视频" type="file" accept="video/*,.mov,.mp4,.webm,.mkv,.avi,.mts,.ts,.m2ts,.flv,.wmv,.mpg,.mpeg,.3gp" onChange={e=>{file(e.target.files?.[0]);e.target.value=''}}/>
    {note&&<div role="status" className="notice">{note}<button aria-label="关闭提示" onClick={()=>setNote('')}><X size={14}/></button></div>}
    {tab==='studio'?<><div className="grid editLayout"><section className="card videoCard">
      <div className="stageToolbar"><div className="stageModes" role="group" aria-label="舞台布局"><button aria-pressed={!split} onClick={()=>setSplit(false)}>单屏</button><button aria-pressed={split} onClick={()=>setSplit(true)}>2D+3D 同屏</button></div><button className="calibrationToggle" aria-pressed={calibration.enabled} disabled={!meta.d} onClick={calibration.toggle}><Crosshair size={15}/>点选校准</button></div>
      <div className="screen stageViewport" data-mode={split?'split':'single'}>
      {clip?<div className="stage sourceStage" data-hot={hot} data-calibrating={calibration.enabled}><video key={clip.id} ref={bindVideo} aria-label="训练原片" src={clip.url} playsInline preload="auto" onClick={e=>{if(calibration.enabled){calibration.click(e);return}const v=e.currentTarget;if(v.paused)v.play().catch(()=>setErr('播放失败，请重试。'));else v.pause()}} onPlay={()=>setPlaying(true)} onPause={()=>setPlaying(false)} onEnded={()=>setPlaying(false)} onLoadedMetadata={e=>{e.currentTarget.playbackRate=speed}}/>{overlay&&<Skeleton frame={frame} w={meta.w} h={meta.h} side={side} upper={upper}/>}
        {trailOn&&<BarTrail points={track.points} time={time} w={meta.w} h={meta.h} rep={active}/>} {calibration.overlay}<AlertHud alerts={alerts} time={time} seek={inspectAlert}/>
      </div>:<div className="dropArea"><Film size={32}/><h2>尚未选择训练视频</h2><p>从训练素材库导入或选择原片后，在这里复盘。</p><small>MP4、MOV、WebM 等 · 最长 3 分钟</small></div>}
      {split&&<World frame={frame} reason={why} action={!clip||busy?undefined:valid.length?'跳到最近可用骨架':!samples&&meta.d?'开始分析':undefined} act={()=>{if(valid.length)jump();else if(clip&&!samples&&meta.d)void run()}}/>}</div>
      {clip&&<Transport video={player} duration={meta.d} time={time} playing={playing} speed={speed} rate={setSpeed} seek={seek} step={step} ranges={ranges} jump={jump} sampled={!!samples} phase={samples?phase(active,time,settings.exercise):'未分析'} layers={[{label:'骨架',on:overlay,change:()=>setOverlay(!overlay)},{label:'杠铃轨迹',on:trailOn,change:()=>setTrailOn(!trailOn)},{label:'遮挡推断补全',on:completion,change:()=>setCompletion(!completion)},{label:upper?'肩 · 肘 · 躯干 ⇄':'髋 · 膝 · 踝 ⇄',on:upper,change:()=>setUpper(!upper)}]} error={setErr}/>}
      {calibration.tools}
      {samples&&meta.d>0&&<Signals alerts={alerts} faultSeek={inspectAlert} frames={frames} time={time} frame={frame} reps={reps} settings={settings} duration={meta.d} upper={upper} setUpper={setUpper} seek={t=>{video.current?.pause();seek(t)}}/>}
      {clip&&<div className="saveStatus" aria-live="polite"><small>{saveState} {samples&&`· ${reviewStatus} · ${samples.length} 个采样`} {originHint}</small>{saveState.startsWith('保存失败')&&!privateMode&&<button onClick={()=>void persist(clip.id,clip.name,clip.blob,clip.date)}>重试保存</button>}{reviewStatus.includes('失败')&&<button onClick={()=>bump(x=>x+1)}>重试保存复盘</button>}{track.status&&<small>{track.status} · <span className="speedScale"/> 慢 → 快</small>}</div>}
      {decodeError&&<div className="error" role="alert"><b>{converting?convertLabel:'尚无可解码画面'}</b><p>保留原声，不改原片。限 3 分钟、200 MB，不支持加密或损坏的轨道。</p>{converting?<><progress max="100" value={nativeJob.current?undefined:conversionPct}/><button onClick={()=>{stopConvert();setNote('已取消自动解码，原件未改动。')}}>取消转换</button></>:clip?.blob&&<button onClick={convert}>重试兼容解码</button>}</div>}
      {err&&<div role="alert" className="error">{err}</div>}{busy&&<div className="progress"><span>{label} · {pct}%</span><progress max="100" value={pct}/><button onClick={()=>{cancel();setNote('已取消分析，未生成报告。')}}>取消分析</button></div>}</section>
      <aside className="inspector"><div className="dockTabs" role="tablist" aria-label="检视坞">{(['issues','reps','settings'] as const).map(k=><button key={k} role="tab" aria-selected={dock===k} onClick={()=>setDock(k)}>{k==='issues'?<>问题预警 <em>{alerts.length}</em></>:k==='reps'?'逐次数据':'设置与精细'}</button>)}</div><div className="dockBody"><section role="tabpanel" hidden={dock!=='issues'}>{samples?<AlertPanel alerts={alerts} exercise={settings.exercise} checkedScope={checkedScope} seek={inspectAlert}/>:<div className="dockEmpty"><ScanIcon/><h3>{clip?'等待动作分析':'尚无复盘问题'}</h3><p>{clip?'选择动作和拍摄视角后开始分析。':'导入并分析视频后，可在这里逐条回看问题帧。'}</p>{clip&&<button onClick={()=>setDock('settings')}>打开设置与精细</button>}</div>}</section>
      <section role="tabpanel" hidden={dock!=='reps'}>{result?<><h2>逐次动作证据</h2><ReportView r={result} seek={seek}/><Editor key={`${clip?.id}-${settings.view}-${settings.exercise}`} clean={clean} reps={reps} time={time} duration={meta.d} onChange={setManual}/><ReportActions r={result} save={save}/><details className="metricExtra"><summary>其他指标曲线</summary><select aria-label="曲线指标" value={metric} onChange={e=>setMetric(e.target.value as Metric)}>{options.map(k=><option key={k} value={k}>{metrics[k].join(' · ')}</option>)}</select><Plot frames={frames} time={time} duration={meta.d} metric={metric} seek={seek}/></details></>:<p className="hint">分析后可查看重复、目标与证据时间。</p>}</section>
      <section className="config" role="tabpanel" hidden={dock!=='settings'}><h2>分析设置</h2>
      <fieldset disabled={busy}><legend>动作类型</legend><div className="switch">{(['squat','deadlift','powerClean'] as const).map(k=><button key={k} aria-pressed={settings.exercise===k} className={settings.exercise===k?'selected':''} onClick={()=>update('exercise',k)}>{k==='squat'?<Activity/>:<Dumbbell/>}{exNames[k]}</button>)}</div>{clean&&<p className="hint">地面杠铃高翻（Power Clean），不含悬垂高翻或全蹲翻。建议固定侧拍、优先 60 fps；接杠观察点需人工核对。</p>}</fieldset>
      <fieldset disabled={busy}><legend>拍摄视角</legend><div className="switch">{(['side','front'] as const).map(k=><button key={k} aria-pressed={settings.view===k} className={settings.view===k?'selected':''} onClick={()=>update('view',k)}>{k==='side'?'侧面':'正面'}{settings.view===k&&<Check size={14}/>}</button>)}</div></fieldset>
      <details className="targets"><summary><SlidersHorizontal size={15}/>个人目标与负重 <small>选填</small><ChevronDown size={14}/></summary><p className="hint">{clean?'高翻只描述阶段与人工接杠观察点，不套用深蹲或硬拉的节奏目标。':'不设目标时只描述测量。节奏按目标 ±0.25 s 比较。'}</p>{(['depth','down','up','load'] as const).filter(k=>clean?k==='load':k!=='depth'||settings.exercise==='squat'&&settings.view==='side').map(k=><label key={k}>{({depth:'最低相对深度（−1 至 1 倍股长）',down:'下降用时 (s)',up:'上升用时 (s)',load:'手填负重 (kg)'})[k]}<input aria-label={k} type="number" min={k==='depth'?-1:0} max={k==='depth'?1:undefined} step="any" value={settings[k]??''} placeholder="未设置" onChange={e=>{const v=e.target.valueAsNumber;if(!e.target.value)update(k,null);else if(Number.isFinite(v)&&e.target.validity.valid)update(k,v)}}/></label>)}</details>
      {clean&&<details className="targets"><summary>高翻个人评价目标（选填）</summary><label>接杠膝内夹角（°，容差 ±10°）<input aria-label="个人接杠目标" type="number" min="0" max="180" value={settings.catchKnee??''} onChange={e=>update('catchKnee',e.target.value&&e.target.validity.valid?e.target.valueAsNumber:null)}/></label><label>人工承接至站起（s，容差 ±0.25 s）<input aria-label="起立时间目标" type="number" min=".01" step=".01" value={settings.recoverTime??''} onChange={e=>update('recoverTime',e.target.value&&e.target.validity.valid?e.target.valueAsNumber:null)}/></label></details>}
      <button className="primary" disabled={!meta.d||busy} onClick={run}><Play size={16}/>{busy?'正在分析':samples?'重新分析':err&&clip?'重试分析':'开始分析'}<ArrowRight size={17}/></button>
      {clip&&samples&&meta.d>0&&<DetailView key={clip.id} id={clip.id} url={clip.url} video={player} samples={samples} time={time} frame={frame} cache={clip.allowCache&&!privateMode}/>}</section></div></aside></div>
    </>:<><div className="archiveTabs" role="group" aria-label="归档类型"><button aria-pressed={archive==='videos'} onClick={()=>setArchive('videos')}>合成视频 ({library.items.length})</button><button aria-pressed={archive==='reports'} onClick={()=>setArchive('reports')}>评估报告 ({history.length})</button></div>{archive==='videos'?<ExportLibrary library={library}/>:
    <section className="card historyCard"><h2>评估报告</h2>{!history.length&&<p className="hint"><FolderOpen size={16}/> 尚未归档报告。在「逐次数据」中保存后，可在这里查看。</p>}{history.map(r=><div className="historyline" key={r.id}><button onClick={()=>setHistoryId(r.id===historyId?'':r.id)}><Clapperboard size={17}/>{r.name} · {exNames[r.settings.exercise]}<small>{new Date(r.date).toLocaleString()}</small><ChevronRight size={15}/></button><button aria-label={`删除报告 ${r.name}`} onClick={()=>store(history.filter(x=>x.id!==r.id),'已删除归档报告。')}><Trash2 size={16}/></button></div>)}{historic&&<><ReportView key={historic.id} r={historic}/><ReportActions r={historic}/></>}</section>}</>}
    <footer><span>衡动 v1.5</span><span>单目动作观察，不替代专业评估</span></footer></main>
    {exportOpen&&<div className="scrim"><section role="dialog" aria-modal="true" aria-label="导出分析视频" className="card modal exportModal"><button autoFocus className="modalClose" aria-label="关闭导出" onClick={()=>setExportOpen(false)}><X size={16}/></button><ExportBoundary>
      {clip&&meta.d>0?<ExportPanel key={clip.id} analysis={{needed:!samples,busy,percent:pct,label,error:err,run,cancel,configure:update}} privateMode={privateMode||!clip.allowCache} openLibrary={showLibrary} url={clip.url} blob={clip.blob} name={clip.name} w={meta.w} h={meta.h} duration={meta.d} frames={frames} reps={reps} settings={settings} side={side} barPoints={track.points} alerts={alerts} upper={upper}/>:
      <div className="exportPanel"><h3>导出复盘视频</h3>{clip?<p role="status">{converting?convertLabel:decodeError?'未能解码这段视频，可重试或更换原片。':'正在读取视频画面…'}</p>:<p>先在训练素材库选择原片，再导出复盘视频。</p>}{err&&<p role="alert">{err}</p>}{decodeError&&!converting&&<button onClick={convert}>重试兼容解码</button>}<button onClick={focusShelf}>前往训练素材库</button><button onClick={showLibrary}>查看成品与归档</button></div>}
    </ExportBoundary></section></div>}
    {guide&&<div className="scrim"><section role="dialog" aria-modal="true" aria-label="拍摄指南" className="card modal"><div className="sectionHead"><h2>拍摄指南</h2><button autoFocus onClick={()=>setGuide(false)} aria-label="关闭指南"><X size={18}/></button></div><p>用固定水平机位，从髋高附近拍摄单人全身。让双脚与关节始终入镜；录下准备、完整动作与结束。</p><p><b>侧面</b>用于观察屈曲、躯干倾角及相对深度；<b>正面</b>只看膝部二维投影，需手动标记重复。避免斜拍和移动镜头。</p><p><ShieldCheck size={16}/> 二维复核不诊断损伤；前倾与膝过脚尖本身不是错误。</p><button onClick={()=>setGuide(false)}>知道了</button></section></div>}
  </BackContext.Provider>
}
createRoot(document.getElementById('root')!).render(<App/>)
