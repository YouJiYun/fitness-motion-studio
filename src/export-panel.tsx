import {useEffect,useRef,useState} from 'react'
import {exportVideo,type ExportInput,type Format,type ExportResult} from './video-export'
import {FileActions} from './export-library'
import {storeBrowserExport} from './device'
import {savedExport,exportFileUrl,informExports,type ExportRecord} from './export-record'
import {FolderSettings} from './export-folder'
import {exNames} from './review'
import type {Exercise,Settings} from './engine'
export type ExportPanelProps=ExportInput&{privateMode?:boolean;openLibrary?:()=>void;analysis?:{needed:boolean;busy:boolean;label:string;percent:number;error:string;run:()=>Promise<boolean>;cancel:()=>void;configure:<K extends 'exercise'|'view'>(key:K,value:Settings[K])=>void}}
export function ExportPanel(props:ExportPanelProps){
  const [format,setFormat]=useState<Format>(props.w>props.h?'landscape':'portrait'),[busy,setBusy]=useState(false),[percent,setPercent]=useState(0)
  const [note,setNote]=useState(''),[error,setError]=useState(false),[file,setFile]=useState<{url:string;name:string;blob:Blob;record?:ExportRecord}|null>(null)
  const controller=useRef<AbortController|null>(null),download=useRef('')
  const [queued,queue]=useState(false),analysisCancel=useRef<(()=>void)|null>(null)
  useEffect(()=>()=>{analysisCancel.current?.()},[])
  useEffect(()=>{
    if(!queued||props.analysis?.needed||props.analysis?.busy)return
    queue(false);void start()
  },[queued,props.analysis?.needed,props.analysis?.busy])
  async function analyzeAndExport(){
    const analysis=props.analysis
    if(!analysis||analysisCancel.current||analysis.busy)return
    analysisCancel.current=analysis.cancel
    try{if(await analysis.run())queue(true)}finally{analysisCancel.current=null}
  }
  useEffect(()=>{setFormat(props.w>props.h?'landscape':'portrait')},[props.w,props.h])
  function clear(){if(download.current)URL.revokeObjectURL(download.current);download.current=''}
  useEffect(()=>{
    setFile(null);setBusy(false);setNote('');setError(false);setPercent(0)
    return ()=>{controller.current?.abort();controller.current=null;clear()}
  },[props.url,props.blob])
  async function start(){
    if(controller.current)return
    const ctl=new AbortController();controller.current=ctl
    clear();setFile(null);setBusy(true);setError(false);setPercent(0);setNote('准备合成')
    try{
      const keep=!props.privateMode
      const r:ExportResult=await exportVideo(props,format,ctl.signal,(p,s)=>{if(controller.current===ctl){setPercent(p);setNote(s)}},keep)
      ctl.signal.throwIfAborted()
      const url=URL.createObjectURL(r.blob);download.current=url
      const title=`${props.name.replace(/\.[^.]+$/,'')}-动作复盘-${format==='portrait'?'竖版':'横版'}`,name=`${title}.${r.ext}`
      setFile({url,name,blob:r.blob})
      let record:ExportRecord|undefined
      if(keep){
        if(r.diskUnconfirmed)throw Error('已生成临时文件，但磁盘保存未获确认。请先核对成品库；也可以立即另存。')
        if(r.diskId){record=await savedExport(r.diskId);if(!record)throw Error('服务已返回成品编号，但未能读取磁盘记录。请刷新成品库核对。')}
        else{
          record={id:crypto.randomUUID(),sourceName:props.name,title,exercise:props.settings.exercise,layout:format,width:format==='portrait'?720:1280,height:format==='portrait'?1280:720,duration:props.duration,size:r.blob.size,alertCount:props.alerts.length,createdAt:new Date().toISOString(),ext:r.ext,storage:'browser'}
          await storeBrowserExport(record,r.blob)
        }
        informExports()
      }
      if(controller.current!==ctl)return
      setFile({url:record?.storage==='disk'?exportFileUrl(record.id):url,name:record?.localPath?.split(/[\\/]/).at(-1)??name,blob:r.blob,record});setNote(`${r.detail} · ${record?'已保存到成品库':'仅本次，未入库'}`)
    }catch(e){
      if(controller.current===ctl){setError(!ctl.signal.aborted);setNote(ctl.signal.aborted?'已取消导出，原片不变。':`导出失败：${(e as Error).message}`)}
    }finally{if(controller.current===ctl){controller.current=null;setBusy(false)}}
  }
  return <section className="exportPanel" aria-label="合成分析视频导出">
    <h3>导出复盘视频</h3>
    {!props.analysis?.needed&&props.frames.length>0&&<p className="reuseStatus">✓ 直接复用当前复盘结果（共 {props.frames.length} 帧姿态 · {props.alerts.length} 项提醒，无需重新识别）</p>}
    <p>将骨架、曲线和问题标记合成到原片上；仅在本机处理。</p>
    {props.privateMode?<p className="notice">仅本次，不保存到成品库。关闭前请另存或下载。</p>:<FolderSettings disabled={busy||props.analysis?.busy}/>}
    {props.analysis?.needed&&<fieldset disabled={props.analysis.busy}><legend>分析设置</legend><label>动作 <select aria-label="动作" value={props.settings.exercise} onChange={e=>props.analysis!.configure('exercise',e.target.value as Exercise)}>{Object.entries(exNames).map(([v,n])=><option key={v} value={v}>{n}</option>)}</select></label> <label>拍摄视角 <select aria-label="拍摄视角" value={props.settings.view} onChange={e=>props.analysis!.configure('view',e.target.value as Settings['view'])}><option value="side">侧面</option><option value="front">正面</option></select></label></fieldset>}
    <label>画幅 <select value={format} disabled={busy||props.analysis?.busy} onChange={e=>setFormat(e.target.value as Format)}>
      <option value="portrait">竖版 · 720 × 1280</option><option value="landscape">横版 · 1280 × 720</option>
    </select></label>{' '}
    {props.analysis?.busy?<div><p role="status">{props.analysis.label} · {props.analysis.percent}%</p><progress aria-label="分析进度" value={props.analysis.percent} max={100}/><button onClick={props.analysis.cancel}>取消分析</button></div>:
      props.analysis?.needed?<><p>此原片还没有姿态数据。分析完成后会按所选画幅自动导出。</p>{props.analysis.error&&<p role="alert">{props.analysis.error}</p>}<button onClick={analyzeAndExport}>一键分析并生成复盘视频</button></>:
      busy?<button type="button" onClick={()=>controller.current?.abort()}>取消导出</button>:
      <button type="button" className="exportAction" onClick={start} disabled={!(props.url||props.blob)||!(props.duration>0)}>生成分析视频</button>}
    {busy&&<div><progress aria-label="合成进度" value={percent} max={100}/> {percent}%</div>}
    {note&&<p role={error?'alert':'status'}>{note}</p>}
    {file&&<><video className="exportPreview" aria-label="合成结果预览" src={file.url} controls playsInline preload="metadata"/><FileActions record={file.record} blob={file.blob} url={file.url} name={file.name} openLibrary={props.openLibrary} deleted={()=>{setFile(null);clear();setNote('成品已删除，原片和复盘不受影响。')}}/></>}
  </section>
}
