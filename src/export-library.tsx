import {useEffect,useRef,useState} from 'react'
import {Check,Copy,Download,FolderOpen,Link,Play,Save,Trash2} from 'lucide-react'
import {deleteBrowserExport,listBrowserExports,readBrowserExport} from './device'
import {diskCatalog,exportFileUrl,exportsChanged,informExports,type ExportRecord} from './export-record'
import {exNames} from './review'
import {FolderSettings,playExport,revealExport,saveExportAs} from './export-folder'

export function useExportLibrary(){
  const [items,setItems]=useState<ExportRecord[]>([]),[directory,dir]=useState(''),[status,statusSet]=useState<'loading'|'ready'|'partial'>('loading'),[error,err]=useState('')
  const revision=useRef(0)
  async function refresh(){
    const r=++revision.current,[a,b]=await Promise.allSettled([diskCatalog(),listBrowserExports()])
    if(r!==revision.current)return
    const errors=[a,b].flatMap(x=>x.status==='rejected'?[String(x.reason)]:[])
    setItems(prior=>[...(a.status==='fulfilled'?a.value?.items??[]:prior.filter(x=>x.storage==='disk')),...(b.status==='fulfilled'?b.value:prior.filter(x=>x.storage==='browser'))].sort((x,y)=>y.createdAt.localeCompare(x.createdAt)))
    if(a.status==='fulfilled')dir(a.value?.directory??'')
    err(errors.join('；'));statusSet(errors.length?'partial':'ready')
  }
  useEffect(()=>{void refresh();const update=()=>void refresh();window.addEventListener(exportsChanged,update);window.addEventListener('focus',update);return()=>{revision.current++;window.removeEventListener(exportsChanged,update);window.removeEventListener('focus',update)}},[])
  return {items,directory,status,error,refresh}
}
type SaveHandle={createWritable:()=>Promise<{write:(data:Blob)=>Promise<void>;close:()=>Promise<void>;abort:()=>Promise<void>}>;getFile:()=>Promise<File>}
type Picker=(options:{suggestedName:string;types:{description:string;accept:Record<string,string[]>}[]})=>Promise<SaveHandle>

export function FileActions({record,blob,url,name,openLibrary,deleted}:{record?:ExportRecord;blob?:Blob;url:string;name:string;openLibrary?:()=>void;deleted?:()=>void}){
  const [note,setNote]=useState(''),[failure,fail]=useState(false),[copyText,manualCopy]=useState(''),[confirm,ask]=useState(false),[busy,lock]=useState(false)
  const picker=(window as Window&{showSaveFilePicker?:Picker}).showSaveFilePicker
  const disk=record?.storage==='disk',link=disk?exportFileUrl(record.id,true):url
  const native=disk&&record.ext==='mp4'&&/^[a-z]:\\/i.test(record.localPath??'')
  async function copy(value:string,label:string){
    manualCopy('');fail(false)
    try{if(!navigator.clipboard?.writeText)throw Error();await navigator.clipboard.writeText(value);setNote(`${label}已复制。`)}
    catch{manualCopy(value);setNote(`当前浏览器不允许自动复制。请选中下方${label}并复制。`)}
  }
  async function saveAs(){
    if(busy||!picker&&!native)return
    lock(true);fail(false);setNote('')
    try{
      const ext=record?.ext??(name.endsWith('.webm')?'webm':'mp4'),mime=`video/${ext}`
      let handle:SaveHandle|undefined
      if(picker)try{handle=await picker.call(window,{suggestedName:name,types:[{description:`${ext.toUpperCase()} 视频`,accept:{[mime]:[`.${ext}`]}}]})}
      catch(e){if(!native||!(e instanceof DOMException)||!['SecurityError','NotAllowedError','NotSupportedError'].includes(e.name))throw e}
      if(!handle){
        if(!native)throw Error('另存对话框不可用')
        const saved=await saveExportAs(record.id)
        if(saved.cancelled)setNote('已取消另存为。')
        else if(saved.name&&saved.size===record.size)setNote(`已另存为 ${saved.name}（${saved.size.toLocaleString()} 字节）。`)
        else throw Error('未能确认保存结果')
        return
      }
      let data=blob
      if(!data){const res=await fetch(url,{mode:'same-origin',redirect:'error'});if(!res.ok)throw Error(`读取成品失败（${res.status}）`);data=await res.blob()}
      if(!data.size||record&&record.size!==data.size)throw Error('读取字节数与成品记录不符，未写入文件。')
      const dest=await handle.createWritable()
      try{await dest.write(data);await dest.close()}catch(e){await dest.abort().catch(()=>{});throw e}
      const stored=await handle.getFile();if(stored.size!==data.size)throw Error('另存文件大小不符，请检查所选位置。')
      setNote(`已另存为 ${stored.name}（${stored.size.toLocaleString()} 字节）。`)
    }catch(e){if(e instanceof DOMException&&e.name==='AbortError')setNote('已取消另存为。');else{fail(true);setNote(`另存为失败：${String(e)}`)}}finally{lock(false)}
  }
  async function openNative(play:boolean){
    if(!native||busy)return
    lock(true);fail(false);setNote('')
    try{if(play)await playExport(record.id);else await revealExport(record.id)
      setNote(play?'已请求使用系统默认播放器打开成品。':'已请求在资源管理器中选中成品。')
    }catch(e){fail(true);setNote(`打开失败：${String(e)}`)}finally{lock(false)}
  }
  async function remove(){if(!record||busy)return;lock(true);fail(false)
    try{if(disk){const res=await fetch(`/api/exports/${encodeURIComponent(record.id)}`,{method:'DELETE',mode:'same-origin',redirect:'error'});if(!res.ok)throw Error(`HTTP ${res.status}`)}else await deleteBrowserExport(record.id)
      informExports();deleted?.();ask(false)
    }catch(e){fail(true);setNote(`未能确认删除：${String(e)}。可刷新成品列表核对。`)}finally{lock(false)}
  }
  return <div className="fileActions">
    {disk&&record.localPath?<div className="diskLocation"><input className="pathLine" aria-label="本机成品路径" title={record.localPath} readOnly value={record.localPath} onFocus={e=>e.target.select()}/><button title="复制本机路径" aria-label="复制本机路径" onClick={()=>copy(record.localPath!,'本机路径')}><Copy size={14}/></button></div>:<p className="hint">{record?'浏览器存储，无独立磁盘路径。':'仅本次可用，关闭前请另存或下载。'}</p>}
    <div className="fileLinks">
      {native&&<><button disabled={busy} title="用系统默认播放器打开" onClick={()=>openNative(true)}><Play size={13}/>用系统播放器打开</button><button disabled={busy} onClick={()=>openNative(false)}><FolderOpen size={14}/>打开所在文件夹</button></>}
      {(picker||native)&&<button disabled={busy||!url} title="选择位置另存为…" onClick={saveAs}><Save size={14}/>另存为…</button>}
      {link&&<a href={link} download={name} title={`下载 ${name}`} onClick={()=>{fail(false);setNote('已请求下载，请在浏览器下载记录中确认结果。')}}><Download size={14}/>下载</a>}
      {disk&&<details className="linkDisclosure"><summary>链接</summary><button onClick={()=>copy(link,'下载链接')}><Link size={13}/>复制下载链接</button></details>}
      {openLibrary&&record&&<button onClick={openLibrary}>前往成品与归档</button>}
      {record&&!confirm&&<button className="removeExport" title="删除成品" aria-label={`删除成品 ${record.title}`} disabled={busy} onClick={()=>ask(true)}><Trash2 size={14}/></button>}
    </div>
    {!picker&&!native&&<small>当前面板不提供系统另存对话框，可使用浏览器下载。</small>}
    {confirm&&<div className="deleteExportConfirm" role="group" aria-label="删除确认"><span>删除「{record?.title}」？不会删除原片或复盘。</span><button onClick={()=>ask(false)} disabled={busy}>取消</button><button onClick={remove} disabled={busy}>确认删除</button></div>}
    {note&&<p role={failure?'alert':'status'}>{note}</p>}{copyText&&<input autoFocus aria-label="手动复制内容" value={copyText} readOnly onFocus={e=>e.target.select()}/>}
  </div>
}
function FinishedCard({record}:{record:ExportRecord}){
  const [url,setUrl]=useState(''),[error,fail]=useState('')
  useEffect(()=>{if(record.storage==='disk')return
    let active=true,objectURL='';readBrowserExport(record.id).then(b=>{if(!active)return;if(!b||b.size!==record.size)throw Error('成品数据缺失或不完整。');objectURL=URL.createObjectURL(b);setUrl(objectURL)}).catch(e=>{if(active)fail(String(e))})
    return()=>{active=false;if(objectURL)URL.revokeObjectURL(objectURL)}
  },[record.id,record.storage,record.size])
  const src=record.storage==='disk'?exportFileUrl(record.id):url
  return <article className="finishedCard"><video src={src||undefined} controls playsInline preload="metadata" aria-label={`成品预览 ${record.title}`} onError={()=>fail('成品无法播放，请刷新列表核对文件。')}/><div className="finishedInfo"><h2 title={record.title}>{record.title}</h2><p>{record.layout==='portrait'?'竖版':'横版'} · {record.width}×{record.height} · {record.duration.toFixed(2)} s · {(record.size/1000000).toFixed(1)} MB · {record.alertCount} 项预警</p><small>{exNames[record.exercise]} · {new Date(record.createdAt).toLocaleString()}</small>{error&&<p role="alert">{error}</p>}
    <FileActions record={record} url={src} name={record.localPath?.split(/[\\/]/).at(-1)??`${record.title}.${record.ext}`}/></div></article>
}
export function ExportLibrary({library}:{library:ReturnType<typeof useExportLibrary>}){
 return <section className="finishedLibrary" aria-label="已导出视频"><FolderSettings showOpenDirectory={false}/>
   {library.error&&<p role="alert">{library.error}</p>}{library.status==='loading'?<p>正在读取成品…</p>:!library.items.length&&library.status==='ready'?<div className="finishedEmpty"><Check size={24}/><h3>尚无已保存的成品</h3><p>从动作复盘台导出视频后，可在这里播放、另存或删除。</p></div>:null}
   <div className="finishedGrid">{library.items.map(r=><FinishedCard key={r.storage+':'+r.id} record={r}/>)}</div></section>
}
