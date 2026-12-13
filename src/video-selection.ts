export const activeVideoKey='hengdong.activeVideoId'
export function chooseSavedVideo<T extends {id:string}>(entries:readonly T[],active:string|null){
  return entries.find(e=>e.id===active)??entries[0]
}
export function analyzedPose(samples:unknown):boolean{
  return Array.isArray(samples)&&samples.length>0
}
