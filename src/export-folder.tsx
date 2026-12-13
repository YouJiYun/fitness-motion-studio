import {useEffect,useRef,useState} from 'react'
import {Copy,FolderOpen,FolderCog,Pencil} from 'lucide-react'
import {informExports} from './export-record'
type FolderConfig={directory:string;canPickFolder?:boolean;canOpenFolder?:boolean}
const loopback=()=>['localhost','127.0.0.1','[::1]'].includes(location.hostname)
async function local(path:string,body?:object){
  if(!loopback())throw Error('此操作需要在本机回环工作台执行。')
  const res=await fetch(path,{method:body?'POST':'GET',cache:'no-store',mode:'same-origin',redirect:'error',headers:body?{'Content-Type':'application/json','X-Motion-User-Action':'1'}:undefined,body:body?JSON.stringify(body):undefined})
  if(!res.headers.get('content-type')?.includes('application/json')){if(!body)return null;throw Error('当前没有本机目录服务。')}
  const result=await res.json();if(!res.ok)throw Error(result.error||`HTTP ${res.status}`)
  return result
}
export async function revealExport(id:string){await local('/api/open-export-folder',{id})}
export async function openExportDirectory():Promise<void>{await local('/api/open-export-folder',{})}
export async function playExport(id:string){await local('/api/open-export-file',{id})}
export async function saveExportAs(id:string):Promise<{cancelled?:boolean;name?:string;size?:number}>{return local('/api/save-export-as',{id})}
export function FolderSettings({disabled=false,showOpenDirectory=true}:{disabled?:boolean;showOpenDirectory?:boolean}){
  const [config,set]=useState<FolderConfig|null>(),[editing,edit]=useState(false),[draft,input]=useState(''),[busy,lock]=useState(false),[message,tell]=useState(''),[failed,fail]=useState(false)
  const field=useRef<HTMLInputElement>(null)
  const load=()=>loopback()?local('/api/export-config'):Promise.resolve(null)
  useEffect(()=>{let active=true;const refresh=()=>load().then(c=>{if(active)set(c)}).catch(e=>{if(active){fail(true);tell(String(e));set(null)}});refresh();window.addEventListener('export-folder-changed',refresh);return()=>{active=false;window.removeEventListener('export-folder-changed',refresh)}},[])
  async function change(path:string,params:object){
    if(busy||disabled)return;lock(true);fail(false);tell('')
    try{const c=await local(path,params);if(c?.cancelled){tell('已取消，保存路径未改变。');return}
      const current=c?.directory?c:await load();if(!current?.directory)throw Error('未能确认新的保存路径。')
      set(current);edit(false);window.dispatchEvent(new Event('export-folder-changed'));informExports();tell('保存路径已更新，下次导出将使用此目录。')
    }catch(e){fail(true);tell(String(e))}finally{lock(false)}
  }
  async function open(){try{await openExportDirectory();fail(false);tell('已请求在资源管理器打开目录。')}catch(e){fail(true);tell(String(e))}}
  async function copy(){fail(false);try{await navigator.clipboard.writeText(config!.directory);tell('完整路径已复制。')}catch{field.current?.focus();field.current?.select();tell('请复制已选中的完整路径。')}}
  return <section className="folderChoice" aria-label="导出保存路径">
    <div className="folderBar"><strong><FolderCog size={15}/>导出目录</strong>
      {config?.directory?<><input ref={field} className="pathLine" title={config.directory} aria-label="当前导出保存路径" readOnly value={config.directory} onFocus={e=>e.target.select()}/>
        <button type="button" title="复制完整路径" aria-label="复制完整路径" onClick={copy}><Copy size={14}/></button>
        {showOpenDirectory&&config.canOpenFolder!==false&&<button type="button" title="打开导出文件夹" aria-label="打开导出文件夹" onClick={open}><FolderOpen size={14}/></button>}
        <button type="button" disabled={busy||disabled} aria-expanded={editing} onClick={()=>{input(config.directory);edit(!editing)}}><Pencil size={13}/>{editing?'收起':'更改目录…'}</button>
      </>:<small>{config===undefined?'正在读取…':'无本机目录，使用浏览器存储'}</small>}</div>
    {editing&&config?.directory&&<form onSubmit={e=>{e.preventDefault();if(draft.trim())void change('/api/export-config',{directory:draft.trim()})}}>
      <label>新的本机文件夹<input autoFocus disabled={busy||disabled} value={draft} onChange={e=>input(e.target.value)}/></label>
      <div className="fileLinks">{config.canPickFolder!==false&&<button type="button" disabled={busy||disabled} onClick={()=>change('/api/pick-folder',{})}><FolderOpen size={14}/>选择文件夹…</button>}
      <button type="submit" disabled={!draft.trim()||busy||disabled}>应用保存路径</button></div>
      <small>可输入新目录，应用时自动创建。仅影响之后的导出。</small></form>}
    {message&&<p role={failed?'alert':'status'}>{message}</p>}</section>
}
