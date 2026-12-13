import type {Settings,Rep,Sample} from './engine'
import type {ExportRecord} from './export-record'
import {analyzedPose} from './video-selection.ts'
export type Mark={x:number;y:number;t:number;start:boolean;source?:'auto-bar';bar?:import('./bar').Bar}
export type Review={schema:1;model:string;settings:Settings;samples:Sample[];manual:Rep[]|null;segments:Rep[];marks:Mark[];updated:string;assumption?:string}
export type VideoEntry={id:string;name:string;size:number;date:string;type:string;analyzed?:boolean}
type StoredVideo=VideoEntry&{blob:Blob}
async function openDB(){
  return new Promise<IDBDatabase>((resolve,reject)=>{
    const r=indexedDB.open('hengdong.device.videos',1)
    r.onupgradeneeded=()=>{r.result.createObjectStore('meta',{keyPath:'id'});r.result.createObjectStore('data')}
    r.onsuccess=()=>{r.result.onversionchange=()=>r.result.close();resolve(r.result)}
    r.onerror=()=>reject(r.error)
  })
}
async function tx<T>(mode:IDBTransactionMode,run:(t:IDBTransaction)=>()=>T){
  const db=await openDB()
  try{return await new Promise<T>((resolve,reject)=>{const t=db.transaction(['meta','data'],mode);const result=run(t);t.oncomplete=()=>{try{resolve(result())}catch(e){reject(e)}};t.onabort=()=>reject(t.error??new Error('存储操作被中断'));t.onerror=()=>reject(t.error)})}finally{db.close()}
}
export const listVideos=()=>tx('readonly',t=>{
  const r=t.objectStore('meta').getAll(),data=t.objectStore('data')
  r.onsuccess=()=>{for(const entry of r.result as VideoEntry[])if(entry.analyzed===undefined){
    const pose=data.get(poseKey(entry.id)),review=data.get(reviewKey(entry.id))
    review.onsuccess=()=>{entry.analyzed=review.result?.schema===1&&analyzedPose(pose.result)}
  }}
  return ()=> (r.result as VideoEntry[]).sort((a,b)=>b.date.localeCompare(a.date))
})
export const listBrowserExports=()=>tx('readonly',t=>{
  const r=t.objectStore('data').getAll(IDBKeyRange.bound(['export-meta',''],['export-meta',[]]))
  return ()=>r.result as ExportRecord[]
})
export const storeBrowserExport=(meta:ExportRecord,blob:Blob)=>tx('readwrite',t=>{
  if(blob.size!==meta.size||!blob.size)throw Error('成品大小不符')
  const d=t.objectStore('data');d.add(meta,['export-meta',meta.id]);d.add(blob,['exported-video',meta.id]);return ()=>undefined
})
export const readBrowserExport=(id:string)=>tx('readonly',t=>{const r=t.objectStore('data').get(['exported-video',id]);return ()=>r.result as Blob|undefined})
export const deleteBrowserExport=(id:string)=>tx('readwrite',t=>{const d=t.objectStore('data');d.delete(['export-meta',id]);d.delete(['exported-video',id]);return ()=>undefined})
export const saveVideo=(v:StoredVideo)=>tx('readwrite',t=>{const {blob,...meta}=v;t.objectStore('meta').put({...meta,analyzed:false});t.objectStore('data').put(blob,v.id);return ()=>undefined})
export const readVideo=(id:string)=>tx('readonly',t=>{const r=t.objectStore('data').get(id);return ()=>r.result as Blob|undefined})
const silentPlaybackKey=(id:string)=>['playback-h264-v1',id]
const playbackKey=(id:string)=>['playback-h264-aac-v2',id]
export const readPlayback=(id:string)=>tx('readonly',t=>{const r=t.objectStore('data').get(playbackKey(id));return ()=>r.result as Blob|undefined})
export const savePlayback=(id:string,b:Blob)=>tx('readwrite',t=>{
  const data=t.objectStore('data'),exists=t.objectStore('meta').getKey(id)
  exists.onsuccess=()=>{if(exists.result!==undefined){data.delete(silentPlaybackKey(id));data.put(b,playbackKey(id))}}
  return ()=>exists.result!==undefined
})
const poseKey=(id:string)=>['pose-observations',id],reviewKey=(id:string)=>['review-state',id]
const denseKey=(id:string)=>['rtmw-m-133-v1',id]
const backKey=(id:string)=>['spine-contour-v2',id,'pixel-probes']
const barTrackKey=(id:string)=>['side-ring-track-v1',id]
type BarCache={scope:string;points:import('./bar-track').BarPoint[]}
export const loadBarTrack=(id:string)=>tx('readonly',t=>{const r=t.objectStore('data').get(barTrackKey(id));return ()=>r.result as BarCache|undefined})
export const storeBarTrack=(id:string,cache:BarCache)=>tx('readwrite',t=>{const r=t.objectStore('meta').getKey(id);r.onsuccess=()=>{if(r.result!==undefined)t.objectStore('data').put(cache,barTrackKey(id))};return ()=>r.result!==undefined})
export const loadBack=(id:string)=>tx('readonly',t=>{const r=t.objectStore('data').get(backKey(id));return ()=>r.result as import('./spine').Back[]|undefined})
export const storeBack=(id:string,rows:import('./spine').Back[])=>tx('readwrite',t=>{const r=t.objectStore('meta').getKey(id);r.onsuccess=()=>{if(r.result!==undefined)t.objectStore('data').put(rows,backKey(id))};return ()=>r.result!==undefined})
export const readDense=(id:string)=>tx('readonly',t=>{const r=t.objectStore('data').get(denseKey(id));return ():import('./detail-timing').DetailBank|undefined=>{
  if(Array.isArray(r.result))return {schema:2,active:'legacy',tracks:[{key:'legacy',rows:r.result}]}
  if(r.result&&r.result.schema!==2)throw Error('精细缓存格式暂不支持。')
  return r.result
}})
export const saveDense=(id:string,bank:import('./detail-timing').DetailBank)=>tx('readwrite',t=>{const r=t.objectStore('meta').getKey(id);r.onsuccess=()=>{if(r.result!==undefined)t.objectStore('data').put(bank,denseKey(id))};return ()=>r.result!==undefined})
export const readReview=(id:string)=>tx('readonly',t=>{const d=t.objectStore('data'),p=d.get(poseKey(id)),r=d.get(reviewKey(id));return ():Review|undefined=>{
  if(!r.result&&!p.result)return undefined
  if(r.result?.schema!==1||!Array.isArray(p.result))throw Error('复盘格式无法读取，原记录未修改')
  return {...r.result,samples:p.result}
}})
export const saveReview=(id:string,state:Review,writePose:boolean)=>tx('readwrite',t=>{
  const d=t.objectStore('data'),m=t.objectStore('meta'),exists=m.get(id)
  exists.onsuccess=()=>{if(exists.result===undefined)return;const {samples,...rest}=state;if(writePose)d.put(samples,poseKey(id));d.put(rest,reviewKey(id))
    if(exists.result.analyzed!==analyzedPose(samples))m.put({...exists.result,analyzed:analyzedPose(samples)})
  }
  return ()=>exists.result!==undefined
})
export const removeVideo=(id:string)=>tx('readwrite',t=>{t.objectStore('meta').delete(id);for(const k of [id,playbackKey(id),silentPlaybackKey(id),poseKey(id),reviewKey(id),denseKey(id),backKey(id),['spine-contour-v2',id],['spine-contour-v1',id],barTrackKey(id)])t.objectStore('data').delete(k);return ()=>undefined})
export async function contentId(b:Blob){
  const hash=await crypto.subtle.digest('SHA-256',await b.arrayBuffer())
  return 'sha256-'+Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('')
}
