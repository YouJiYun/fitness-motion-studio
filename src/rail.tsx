import {useCallback,useEffect,useRef,useState} from 'react'
import {Activity,Archive,FolderOpen,LayoutDashboard,Trash2,Upload} from 'lucide-react'
import {listVideos,removeVideo,type VideoEntry} from './device'

export function useVideoShelf(){
 const [items,set]=useState<VideoEntry[]|null>(null),[failed,error]=useState(false),revision=useRef(0)
 const refresh=useCallback(async()=>{
   const r=++revision.current
   try{const videos=await listVideos();if(r===revision.current){set(videos);error(false)}}
   catch{if(r===revision.current)error(true)}
 },[])
 useEffect(()=>{void refresh();window.addEventListener('shelf-changed',refresh);window.addEventListener('focus',refresh);return()=>{revision.current++;window.removeEventListener('shelf-changed',refresh);window.removeEventListener('focus',refresh)}},[refresh])
 return {items,failed,refresh}
}
type RailProps={
 tab:string;go:(t:string)=>void;clip:{name:string;id:string}|null;open:(entry:VideoEntry)=>void
 notify:(s:string)=>void;deleted:(id:string)=>void;exportCount:number|null;shelf:ReturnType<typeof useVideoShelf>
 importVideo:()=>void;onDropVideo:(file:File)=>void;privateMode:boolean;onPrivacy:(v:boolean)=>void
}
export function Rail({tab,go,clip,open,notify,deleted,exportCount,shelf,importVideo,onDropVideo,privateMode,onPrivacy}:RailProps){
 const {items,failed,refresh}=shelf
 const [dragging,setDragging]=useState(false)
 async function remove(id:string){
   try{await removeVideo(id);deleted(id);await refresh();notify('已删除库内副本，原文件不受影响。')}
   catch{notify('删除失败，请重试。')}
 }
 return <aside className="rail"><div className="brand"><i><Activity/></i>衡动</div>
   <nav aria-label="工作区导航">
     <button aria-current={tab==='studio'?'page':undefined} className={tab==='studio'?'active':''} onClick={()=>go('studio')}><LayoutDashboard size={16}/>动作复盘台</button>
     <button aria-current={tab==='exports'?'page':undefined} className={tab==='exports'?'active':''} onClick={()=>go('exports')}><Archive size={16}/>成品与归档<small className="countBadge">{exportCount??'…'}</small></button>
   </nav>
   <details open className="videoShelf" aria-label="训练素材库" data-dragging={dragging}
     onDragOver={e=>{if(!e.dataTransfer.types.includes('Files'))return;e.preventDefault();e.dataTransfer.dropEffect='copy';setDragging(true)}}
     onDragLeave={e=>{if(!(e.relatedTarget instanceof Node&&e.currentTarget.contains(e.relatedTarget)))setDragging(false)}}
     onDrop={e=>{e.preventDefault();setDragging(false);const file=e.dataTransfer.files[0];if(file){e.currentTarget.open=true;onDropVideo(file)}}}>
     <summary><FolderOpen size={15}/>训练素材库 {items&&<small>({items.length})</small>}</summary>
     <div className="shelfTools"><button className="importVideo" onClick={importVideo}><Upload size={14}/>导入训练视频</button><label className="privateCheck"><input type="checkbox" checked={privateMode} onChange={e=>onPrivacy(e.target.checked)}/>仅本次（不入库）</label></div>
     {failed?<button onClick={refresh}>读取失败 · 重试</button>:items===null?<p>正在读取素材…</p>:items.length===0?<p>暂无本机素材，可将训练视频拖入此处。</p>:items.map(i=><div className="shelfItem" key={i.id}>
       <button className={`shelfEntry ${i.id===clip?.id?'active':''}`} title={i.name} aria-label={i.name} onClick={()=>open(i)}><span>{i.name}</span><small data-analyzed={!!i.analyzed}>{i.analyzed?'已分析':'待分析'}</small></button>
       <button className="shelfRemove" title="删除库内副本" aria-label={`删除已存视频 ${i.name}`} onClick={()=>void remove(i.id)}><Trash2 size={14}/></button>
     </div>)}
   </details></aside>
}
