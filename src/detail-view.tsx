import {useEffect,useMemo,useRef,useState} from 'react'
import {wholebody,type Box,type Detailed} from './dense'
import {readDense,saveDense} from './device'
import {type Frame,type Sample} from './engine'
import {heldRow,mergeRows,sharesAnchors,subjectKey,usable,type DetailBank} from './detail-timing'

export function DetailView({id,url,samples,video,time,frame,cache}:{id:string;url:string;samples:Sample[];video:HTMLVideoElement|null;time:number;frame?:Frame;cache:boolean}){
  const [bank,store]=useState<DetailBank>({schema:2,active:'single',tracks:[]}),[enabled,enable]=useState(false),[busy,setBusy]=useState(false),[p,setP]=useState(0),[msg,tell]=useState(''),[select,selecting]=useState(false),[roi,box]=useState<Box>(),[origin,start]=useState<{x:number;y:number}>(),job=useRef<AbortController|null>(null),preview=useRef<HTMLCanvasElement>(null)
  const [open,setOpen]=useState(false),[shown,setShown]=useState<number|null>(null),[decoder,setDecoder]=useState<HTMLVideoElement|null>(null),details=useRef<HTMLDetailsElement>(null)
  const rows=bank.tracks.find(t=>t.key===bank.active)?.rows??[],valid=useMemo(()=>rows.filter(usable),[rows])
  useEffect(()=>{let alive=true;if(cache)readDense(id).then(b=>{if(alive&&b){store(b);box(b.tracks.find(t=>t.key===b.active)?.roi);enable(true);if(details.current)details.current.open=true}}).catch(()=>{if(alive)tell('精细缓存读取失败。')});return()=>{alive=false;job.current?.abort()}},[id,cache])
  useEffect(()=>{if(!open)return;const d=document.createElement('video');d.muted=true;d.preload='auto';d.onloadeddata=()=>setDecoder(d);d.onerror=()=>tell('无法读取配对原帧。');d.src=url;return()=>{d.onloadeddata=d.onerror=null;setDecoder(null);d.removeAttribute('src');d.load()}},[url,open])
  const row=heldRow(rows,time),paired=enabled&&!select
  const manualFrame=useMemo(()=>row?samples.find(s=>s.t===row.t):undefined,[samples,row])
  const liveTime=paired?null:time
  useEffect(()=>{const c=preview.current;if(!open||!c||!video?.videoWidth)return
    const w=640,h=Math.round(w*video.videoHeight/video.videoWidth),ctx=c.getContext('2d')!
    const blank=()=>{c.width=w;c.height=h;ctx.fillStyle='#172a30';ctx.fillRect(0,0,w,h);ctx.fillStyle='#e2f5ee';ctx.font=`${Math.max(14,w*.028)}px sans-serif`;ctx.textAlign='center';ctx.fillText('此时无可用精细采样，可定位到邻近有效帧',w/2,h/2);setShown(null)}
    if(paired&&(!row||!decoder)){blank();return}
    const draw=()=>{const source=paired?decoder:video;if(!source||source.readyState<2||source.seeking||paired&&Math.abs(source.currentTime-row!.t)>.001)return
    c.width=w;c.height=h;ctx.drawImage(source,0,0,w,h);setShown(paired?row!.t:null)
    if(roi){ctx.strokeStyle='#ffbc70';ctx.strokeRect(roi.x*w,roi.y*h,roi.w*w,roi.h*h)}
    if(!paired||!row)return
    const manual=[27,28,31,32,29,30],map=[15,16,17,20,19,22]
    const pts=row.points.map((v,i)=>{const j=map.indexOf(i),p=j>=0?manualFrame?.points[manual[j]]:undefined;return p?.manual?p:v})
    const ok=(i:number)=>{const p=pts[i];return p&&p.visibility>=.45&&Number.isFinite(p.x+p.y)&&p.x>=0&&p.x<=1&&p.y>=0&&p.y<=1}
    const lines=[[5,6],[5,11],[6,12],[11,12],[5,7],[7,9],[6,8],[8,10],[11,13],[13,15],[12,14],[14,16],[15,17],[15,18],[15,19],[16,20],[16,21],[16,22]]
    for(const root of [91,112])for(let f=0;f<5;f++){const n=root+1+4*f;lines.push([root,n],[n,n+1],[n+1,n+2],[n+2,n+3])}
    for(const [a,b] of lines){if(!ok(a)||!ok(b))continue;ctx.strokeStyle=Math.min(pts[a].visibility,pts[b].visibility)<.65?'#819499':'#75e4c4';ctx.lineWidth=a<23?1.8:1;ctx.beginPath();ctx.moveTo(pts[a].x*w,pts[a].y*h);ctx.lineTo(pts[b].x*w,pts[b].y*h);ctx.stroke()}
    pts.forEach((pt,i)=>{if(!ok(i))return;ctx.fillStyle=pt.manual?'#ffbd55':pt.visibility<.65?'#99aea9':i<23?'#77ffbd':'#8ddaff';ctx.beginPath();ctx.arc(pt.x*w,pt.y*h,i<23?3:1.6,0,Math.PI*2);ctx.fill()})
    }
    if(paired&&decoder&&row){decoder.addEventListener('seeked',draw);if(Math.abs(decoder.currentTime-row.t)>.00001)decoder.currentTime=row.t;else draw();return()=>decoder.removeEventListener('seeked',draw)}
    draw();video.addEventListener('seeked',draw);return()=>video.removeEventListener('seeked',draw)
  },[row,video,liveTime,paired,roi,manualFrame,open,decoder])
  async function run(short=false){if(!video||busy)return;const ctl=new AbortController();job.current=ctl;setBusy(true);setP(0);tell('');video.pause()
    const lo=short?Math.max(0,time-1):0,hi=short?Math.min(video.duration,time+1):video.duration,key=subjectKey(roi)
    try{const data=await wholebody(url,samples.filter(s=>s.t>=lo&&s.t<=hi),ctl.signal,setP,roi,short);ctl.signal.throwIfAborted();if(!data.some(usable))throw Error('该范围未获得可见目标，已有结果保留。')
      const current=bank.tracks.find(t=>t.key===key)?.rows??[]
      const dest=short&&current.length&&!sharesAnchors(current,data)?`${key}:window:${lo}:${hi}`:key
      const rows=short&&dest===key?mergeRows(current,data,lo,hi):data,newBank:DetailBank={schema:2,active:dest,tracks:[...bank.tracks.filter(t=>t.key!==dest),{key:dest,roi,rows}]}
      store(newBank);enable(true);const ok=cache&&await saveDense(id,newBank);if(ok)window.dispatchEvent(new Event('dense-saved'));tell(`${short?`${lo.toFixed(2)}–${hi.toFixed(2)} s · 细查 ${data.length} 个实际采样。`:''}${ok?'精细结果已独立保存。':'本次结果仅在此页面可用。'}`)}
    catch(e){if(!ctl.signal.aborted)tell(String(e));else tell('已取消，已有结果保留。')}finally{setBusy(false);job.current=null}}
  function goto(r?:Detailed){if(video&&r){video.pause();video.currentTime=r.t;enable(true)}}
  return <details ref={details} className="detailView" onToggle={e=>setOpen(e.currentTarget.open)}><summary>精细二维 · RTMW-m（133 点）</summary><p className="hint">全段约 5 次/秒；附近细查读取前后各 1 秒的每个已有姿态采样，不补造摄像帧。精细画面独立显示该采样的原帧，短间隔保持整张证据帧，超过 0.26 秒或目标失效即断开。</p><div className="chips"><button disabled={busy} onClick={()=>{video?.pause();selecting(!select);start(undefined)}}>{select?'取消框选':'框选主角'}</button>{roi&&<button disabled={busy} onClick={()=>box(undefined)}>移除选框</button>}<button disabled={busy} onClick={()=>run(false)}>{rows.length?'重算精细二维':'运行精细二维'}</button><button disabled={busy} onClick={()=>run(true)}>附近 2 秒逐采样细查</button>{busy&&<button onClick={()=>job.current?.abort()}>取消 {p}%</button>}{rows.length>0&&<button onClick={()=>enable(!enabled)}>{enabled?'隐藏精细点':'显示已存精细点'}</button>}</div>
    {bank.tracks.length>1&&<select aria-label="已存精细目标" value={bank.active} onChange={e=>{const key=e.target.value;store({...bank,active:key});box(bank.tracks.find(t=>t.key===key)?.roi);enable(true)}}>{bank.tracks.map((t,i)=><option key={t.key} value={t.key}>{t.key.includes(':window:')?`独立片段 ${i+1}（未确认连续主体）`:t.key==='legacy'?'原有未记录选框':t.roi?`选框 ${i+1}`:'全画面单人'}</option>)}</select>}
    <div style={{textAlign:'center',background:'#172a30'}}><canvas ref={preview} aria-label="精细二维原片" style={{maxWidth:'100%',maxHeight:280,cursor:select?'crosshair':'default'}} onPointerDown={e=>{if(!select)return;e.currentTarget.setPointerCapture(e.pointerId);const r=e.currentTarget.getBoundingClientRect();start({x:(e.clientX-r.left)/r.width,y:(e.clientY-r.top)/r.height})}} onPointerUp={e=>{if(!origin||!select)return;const r=e.currentTarget.getBoundingClientRect(),x=Math.max(0,Math.min(1,(e.clientX-r.left)/r.width)),y=Math.max(0,Math.min(1,(e.clientY-r.top)/r.height)),w=Math.abs(x-origin.x),h=Math.abs(y-origin.y);if(w>.06&&h>.1){box({x:Math.min(x,origin.x),y:Math.min(y,origin.y),w,h});selecting(false)}start(undefined)}}/></div>
    <small>{msg} 播放 {time.toFixed(3)} s · {paired&&shown!==null?`精细原帧 ${shown.toFixed(3)} s`:'当前未显示精细推断。'}</small>{valid.length>0&&<div className="chips"><button onClick={()=>goto(valid.reduce((a,b)=>Math.abs(a.t-time)<=Math.abs(b.t-time)?a:b))}>定位最近精细帧</button><button disabled={!valid.some(r=>r.t<time-.001)} onClick={()=>goto(valid.filter(r=>r.t<time-.001).at(-1))}>上一精细帧</button><button disabled={!valid.some(r=>r.t>time+.001)} onClick={()=>goto(valid.find(r=>r.t>time+.001))}>下一精细帧</button></div>}</details>
}
