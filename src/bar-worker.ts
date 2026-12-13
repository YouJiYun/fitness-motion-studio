import {detectSideRings,sideTracker} from './bar-track'
import type {Sample} from './engine'
const tracker=sideTracker()
self.onmessage=({data}:{data:{done?:boolean;t:number;w:number;h:number;rgba:Uint8Array;pose?:Sample}})=>{
 try{
   if(data.done){self.postMessage({points:tracker.points});return}
   tracker.push(data.t,detectSideRings({width:data.w,height:data.h,data:data.rgba},data.pose))
   self.postMessage({ok:true})
 }catch(e){self.postMessage({error:String(e)})}
}
