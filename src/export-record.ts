import type {Exercise} from './engine'
import type {Format} from './export-layout'
export type ExportRecord={
  id:string;title:string;sourceName:string;exercise:Exercise;layout:Format;width:number;height:number
  duration:number;size:number;alertCount:number;createdAt:string;localPath?:string
  ext:'mp4'|'webm';storage:'disk'|'browser'
}
export const exportsChanged='hengdong-exports-changed'
export function informExports(){window.dispatchEvent(new Event(exportsChanged))}
export function exportFileUrl(id:string,download=false){
  return new URL(`/api/exports/${encodeURIComponent(id)}/file${download?'?download=1':''}`,location.origin).href
}
export async function savedExport(id:string):Promise<ExportRecord|undefined>{
  const res=await fetch(`/api/exports/${encodeURIComponent(id)}`,{mode:'same-origin',cache:'no-store',redirect:'error'})
  if([404,405].includes(res.status))return (await diskCatalog())?.items.find(i=>i.id===id)
  if(!res.ok)throw Error(`无法读取成品记录（${res.status}）`)
  const row=await res.json()
  if(row.id!==id||typeof row.localPath!=='string'||!(row.size>0))throw Error('成品记录与导出响应不符')
  return {...row,ext:'mp4',storage:'disk'}
}
export async function diskCatalog(){
  if(!['127.0.0.1','localhost','[::1]'].includes(location.hostname))return null
  const res=await fetch('/api/exports',{mode:'same-origin',cache:'no-store',redirect:'error'})
  if(res.status===404||res.status===405||res.ok&&!res.headers.get('content-type')?.includes('application/json'))return null
  if(!res.ok)throw Error(`本机成品目录读取失败（${res.status}）`)
  const data=await res.json()
  if(!Array.isArray(data.items)||typeof data.directory!=='string')throw Error('本机服务返回的成品目录格式不正确')
  const items:ExportRecord[]=data.items.map((row:ExportRecord)=>{
    if(typeof row.id!=='string'||typeof row.localPath!=='string'||!(row.size>0))throw Error('本机成品元数据不完整')
    return {...row,ext:'mp4',storage:'disk'}
  })
  return {directory:data.directory as string,items}
}
