import type {MotionAlert} from './alerts'
import type {Frame,Metric} from './engine'
import {pro} from './palette.ts'

export function activatePeak(event:{key?:string;stopPropagation:()=>void;preventDefault:()=>void},peak:number,seek:(t:number)=>void){
  if(event.key!=null&&event.key!==' '&&event.key!=='Enter')return
  event.preventDefault();event.stopPropagation();seek(peak)
}

const short:Record<string,string>={'back-15':'背弧','back-20':'背弧','squat-depth':'深度','squat-lean':'前倾','squat-width':'膝距','squat-bottom-back':'底部背弧','deadlift-straight-knee':'屈膝少','deadlift-lockout':'后仰','clean-elbow':'早屈肘','clean-catch-depth':'接杠深','clean-catch-straight':'缓冲少'}
export function faultPins(alerts:readonly MotionAlert[],frames:readonly Frame[],keys:readonly Metric[],duration:number){
  if(!(duration>0))return []
  return alerts.filter(a=>Number.isFinite(a.peak)&&a.peak>=0&&a.peak<=duration).map(a=>{
    const graphX=(t:number)=>600*Math.max(0,Math.min(1,t/duration))
    const metric:Metric|undefined=a.joint.includes('背部')||a.joint.includes('杠铃')?undefined:a.joint.includes('肘')?'elbow':a.joint.includes('膝')?'knee':a.joint.includes('髋')?'hip':a.joint.includes('躯干')?'trunk':undefined
    let l=0,r=frames.length;while(l<r){const m=(l+r)>>1;if(frames[m].t<a.peak)l=m+1;else r=m}
    const closest=[frames[l-1],frames[l]].filter(Boolean).sort((u,v)=>Math.abs(a.peak-u.t)-Math.abs(a.peak-v.t))[0]
    const value=closest&&Math.abs(closest.t-a.peak)<.08&&metric&&keys.includes(metric)?closest.values[metric]:null
    const label=short[a.code]??(a.code.includes('early-hip')?'臀先升':a.code.includes('setup')?'起始':a.code.includes('bar')?'杠漂':a.code.includes('extension')?'伸展':'复核')
    return {alert:a,start:graphX(a.start),end:graphX(a.end),x:graphX(a.peak),y:value==null?9:94-.43*value,label,color:a.level==='warning'?pro.warning:pro.notice}
  })
}
