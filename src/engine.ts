export type Exercise = 'squat' | 'deadlift' | 'powerClean'
export type View = 'side' | 'front'
export type Point = { x:number; y:number; visibility:number;manual?:boolean;betweenObserved?:boolean;inferred?:'temporal'|'support'|'ik'|'soft'|'dense' }
export type Sample = { t:number; points:Point[]; people:number; floor?:number;detectedPeople?:number; interval?:number; viewRatio?:number;world?:(Point&{z:number})[] }
export type Metric = 'knee'|'hip'|'ankle'|'shoulder'|'elbow'|'trunk'|'depth'|'width'|'offset'
export const metrics:Record<Metric,[string,string]> = {
  knee:['膝内夹角','°'],hip:['髋内夹角','°'],ankle:['踝内夹角','°'],shoulder:['肩内夹角','°'],elbow:['肘内夹角','°'],trunk:['躯干倾角','°'],
  depth:['髋膝相对深度','倍股长'],width:['膝间投影宽度','倍踝距'],offset:['左右膝投影偏移差','倍踝距']
}
export type Frame = Sample & { values:Record<Metric,number|null>; quality:string;interpolated?:boolean;estimated?:Partial<Record<Metric,boolean>>;spineNodes?:{x:number;y:number}[];spineOffsets?:number[];spineCalibrated?:boolean;backAngle?:number }
export type Rep = { start:number; extension?:number; turn:number; end:number; complete:boolean; manual:boolean }
export type Settings = {exercise:Exercise; view:View; load:number|null; depth:number|null; down:number|null; up:number|null;catchKnee?:number|null;recoverTime?:number|null;angleConvention?:'included'}
export const defaults:Settings={exercise:'squat',view:'side',load:null,depth:null,down:null,up:null,angleConvention:'included'}
export const upgradeSettings=(s:Settings):Settings=>s.angleConvention==='included'?s:{...s,angleConvention:'included',catchKnee:s.catchKnee==null?null:180-s.catchKnee}
const legs=[[11,23,25,27],[12,24,26,28]]
export const visible = (p?:Point) => !!p && (p.visibility>=0.6||!!p.inferred||p.manual===true) && p.x>=0.005 && p.x<=0.995 && p.y>=0.005 && p.y<=0.995
export function chooseSide(samples:Sample[]) {
  const score=legs.map((ids,side)=>samples.reduce((sum,s)=>sum+(s.people===1?ids.reduce((n,i)=>n+(visible(s.points[i])?s.points[i].visibility:0),0)+(ids.every(i=>visible(s.points[i]))?4:0)+[29+side,31+side].filter(i=>visible(s.points[i])).length:0),0))
  return score[1]>score[0]?1:0
}
export function rejectSpikes(samples:Sample[]){
  return samples.map((s,i)=>{const a=samples[i-1],b=samples[i+1];if(!a||!b||[a,s,b].some(z=>z.people!==1)||Math.max(s.t-a.t,b.t-s.t)>.10)return s
    const points=s.points.map((p,j)=>{if(j<11||!visible(p)||p.manual||!visible(a.points[j])||!visible(b.points[j]))return p
      const gap=(u:Point,v:Point)=>Math.hypot(u.x-v.x,u.y-v.y),left=a.points[j],right=b.points[j]
      return gap(left,right)<.035&&Math.min(gap(p,left),gap(p,right))>.12?{...p,visibility:0}:p})
    return {...s,points}})
}
const dist=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.y-b.y)
export function includedAngle(a:Point,b:Point,c:Point){
  const scale=dist(a,b)*dist(b,c)
  if(scale<4)return null
  const cos=((a.x-b.x)*(c.x-b.x)+(a.y-b.y)*(c.y-b.y))/scale
  return Math.acos(Math.max(-1,Math.min(1,cos)))*180/Math.PI
}
export function measure(s:Sample,w:number,h:number,view:View,side:number):Frame{
  const values:Frame['values']={knee:null,hip:null,ankle:null,shoulder:null,elbow:null,trunk:null,depth:null,width:null,offset:null}
  const deps:Partial<Record<Metric,number[]>>={hip:[11,23,25],knee:[23,25,27],ankle:[25,27,29,31],trunk:[11,23],depth:[23,25],shoulder:[23,11,13],elbow:[11,13,15]}
  const out=(quality:string)=>({...s,values,quality,estimated:Object.fromEntries(Object.entries(deps).filter(([k,ids])=>values[k as Metric]!=null&&ids.some(i=>s.points[i+side]?.inferred&&!s.points[i+side]?.betweenObserved)).map(([k])=>[k,true]))})
  if(s.people!==1)return out(s.people>1?'多人入镜':'未检出人物')
  const p=s.points.map(v=>({...v,x:v.x*w,y:v.y*h}))
  const ok=(...ids:number[])=>ids.every(i=>visible(s.points[i]))
  const [sh,hi,kn,an]=legs[side]
  if(s.viewRatio!=null||ok(11,12,23,24)){
    const ratio=s.viewRatio??dist(p[11],p[12])/Math.max(1,(dist(p[11],p[23])+dist(p[12],p[24]))/2)
    if((view==='side'&&ratio>0.52)||(view==='front'&&ratio<0.36))return out('视角不符或不确定')
  }
  if(view==='side'){
    const heel=29+side,toe=31+side,el=13+side,wr=15+side
    if(ok(kn,an,heel,toe)&&dist(p[kn],p[an])>=5&&dist(p[heel],p[toe])>=5){
      if(dist(p[an],p[toe])>=3)values.ankle=includedAngle(p[kn],p[an],p[toe])
    }
    if(ok(hi,sh,el))values.shoulder=includedAngle(p[hi],p[sh],p[el])
    if(ok(sh,el,wr))values.elbow=includedAngle(p[sh],p[el],p[wr])
    if(ok(hi,kn,an))values.knee=includedAngle(p[hi],p[kn],p[an])
    if(ok(sh,hi,kn))values.hip=includedAngle(p[sh],p[hi],p[kn])
    if(ok(sh,hi)&&dist(p[sh],p[hi])>4)values.trunk=Math.atan2(Math.abs(p[sh].x-p[hi].x),p[hi].y-p[sh].y)*180/Math.PI
    if(ok(hi,kn)&&dist(p[hi],p[kn])>8)values.depth=(p[hi].y-p[kn].y)/dist(p[hi],p[kn])
  }else if(ok(25,26,27,28)){
    const base=Math.abs(p[27].x-p[28].x)
    if(base>w*.035){values.width=Math.abs(p[25].x-p[26].x)/base;values.offset=(Math.abs(p[25].x-p[27].x)-Math.abs(p[26].x-p[28].x))/base}
  }
  const n=Object.values(values).filter(v=>v!==null).length
  return out(n===(view==='side'?7:2)?'可见':n?'部分遮挡':'遮挡或缺失')
}
export function segment(frames:Frame[], exercise:Exercise,view:View):Rep[]{
  if(view!=='side')return []
  if(exercise==='powerClean')return cleanCandidates(frames)
  const reps:Rep[]=[]; const dead=exercise==='deadlift'
  let active:Rep|null=null,base:number|null=null,prev:number|null=null,peak=-Infinity,last=0, ready=false
  const flush=()=>{if(active&&last-active.start>=.3)reps.push({...active,end:last}); active=null;prev=null;base=null;ready=false}
  for(const f of frames){
    const raw=f.values[dead?'hip':'knee'];if(raw===null)continue
    if(prev!==null&&f.t-last>.38)flush()
    // Both exercises progress from a low drive signal to a peak and back.
    const signal=dead?80-(180-raw):180-raw
    const val:number=prev===null?signal:prev+(signal-prev)*(1-Math.exp(-(f.t-last)/.09))
    last=f.t;prev=val
    if(!active){
      if(val<=(dead?34:18)){base=f.t;ready=true;continue}
      if(val>=(dead?46:28)){active={start:base??f.t,turn:f.t,end:f.t,complete:false,manual:false};peak=val}
      continue
    }
    if(val>peak){peak=val;active.turn=f.t}
    if(val<=(dead?34:18)){
      if(f.t-active.start>=.35 && peak>=(dead?55:33)){
        active.end=f.t;active.complete=ready&&active.turn-active.start>=.10&&f.t-active.turn>=.10
        reps.push(active)
      }
      active=null;base=f.t;ready=true
    }
  }
  flush();return reps
}
// Ordered body events only. Even a strong sequence does not prove a floor start or bar reception.
function cleanCandidates(frames:Frame[]):Rep[]{
  const found:Rep[]=[]
  let state:'setup'|'extend'|'dip'|'recover'='setup',start=0,extension=0,catchT=0,catchK=0,last=-Infinity,minHip=180
  for(const f of frames){
    if(f.values.hip===null||f.values.knee===null){state='setup';continue}
    const hip=180-f.values.hip,knee=180-f.values.knee,t=f.t
    if(t-last>.10||t-start>4)state='setup'
    last=t
    if(state==='setup'){
      if(hip>=65&&knee>=35){start=t;state='extend'}
    }else if(state==='extend'){
      if(hip>=65&&knee>=35)start=t
      else if(hip<=32&&knee<=38&&t-start>=.08){extension=t;minHip=hip;state='dip'}
    }else if(state==='dip'){
      if(t-extension>.75){state='setup';continue}
      if(hip<minHip){minHip=hip;extension=t}
      if(knee>=45&&hip>=minHip+10&&t-extension>=.045){catchK=knee;catchT=t;state='recover'}
    }else{
      if(knee>catchK){catchK=knee;catchT=t}
      if(knee<=28&&hip<=32&&t-catchT>=.08){
        found.push({start,extension,turn:catchT,end:t,manual:false,complete:false});state='setup'
      }
    }
  }
  return found
}
export function phase(rep:Rep|undefined,t:number,exercise:Exercise){
  if(!rep)return '准备 / 间隔'
  if(exercise==='powerClean'){
    if(t>=rep.end-.02)return '起立结束'
    if(Math.abs(t-rep.turn)<=.025)return rep.manual?'人工接杠观察点':'接杠候选点'
    return t>rep.turn?'接杠后起立':rep.extension!=null&&t>=rep.extension?'下潜 / 重新屈膝':'起始至身体伸展'
  }
  if(Math.abs(t-rep.turn)<=.12)return exercise==='squat'?'底部转换':'身体最高位'
  if(t>=rep.end-.08)return rep.complete?'结束':'片段结束'
  return (t<rep.turn)===(exercise==='squat')?'下降':'上升'
}
function reliable(frames:Frame[],key:Metric,r:Rep){
  const values=frames.filter(f=>f.t>=r.start&&f.t<=r.end&&f.values[key]!==null)
  if(values.length<3||values[0].t-r.start>.27||r.end-values.at(-1)!.t>.27||values.some((f,i)=>i>0&&f.t-values[i-1].t>.32))return null
  return values
}
export function summarize(frames:Frame[],r:Rep,s:Settings){
  const clean=s.exercise==='powerClean'
  const keys:Metric[]=clean?[]:s.view==='side'?['knee','hip','trunk','depth']:['width','offset']
  const peaks=keys.map(key=>{
    const good=reliable(frames,key,r),best=good?.reduce((a,b)=>(key==='knee'||key==='hip'?a.values[key]!<=b.values[key]!:a.values[key]!>=b.values[key]!)?a:b)
    const value=best?.values[key]??null
    const target=key==='depth'&&s.exercise==='squat'?s.depth:null
    return {key,unit:metrics[key][1],value,t:best?.t??null,inferred:!!best?.estimated?.[key],status:value===null?'无法评估':!r.complete||best?.estimated?.[key]?'不确定':target===null?'未设置目标':value>=target?'符合已选目标':'偏离已选目标'}
  })
  const duration=(v:number,target:number|null)=>({value:v,unit:'s',status:!r.complete?'不确定':target===null?'未设置目标':Math.abs(v-target)<=.25?'符合已选目标':'偏离已选目标'})
  const a=r.turn-r.start,b=r.end-r.turn
  const catchAngles=clean?(['hip','knee'] as const).map(key=>{
    const inRep=frames.filter(f=>f.t>=r.start&&f.t<=r.end)
    const before=inRep.filter(f=>f.t<=r.turn).at(-1),after=inRep.find(f=>f.t>=r.turn)
    const near=before&&after&&(r.turn-before.t<=after.t-r.turn?before:after)
    const adjacent=near&&inRep.some(f=>f!==near&&Math.abs(f.t-near.t)<=.075&&f.values[key]!==null)
    const valid=s.view==='side'&&r.manual&&adjacent&&before&&after&&!before.estimated?.[key]&&!after.estimated?.[key]&&after.t-before.t<=.075&&before.values[key]!==null&&after.values[key]!==null
    const value=valid&&near?near.values[key]:null
    return {key,value,unit:'°',t:value!==null?near!.t:null,mark:r.turn,status:value===null?'无法评估':'人工时刻 · 二维测量'}
  }):undefined
  const inRep=frames.filter(f=>f.t>=r.start&&f.t<=r.end)
  return {...r,inferredFrameFraction:inRep.length?inRep.filter(f=>Object.keys(f.estimated??{}).length).length/inRep.length:0,peaks,catchAngles,down:clean?undefined:duration(s.exercise==='squat'?a:b,s.down),up:clean?undefined:duration(s.exercise==='squat'?b:a,s.up)}
}
export function report(id:string,name:string,date:string,s:Settings,frames:Frame[],reps:Rep[],duration:number,side:number,back:{t:number;angle:number}[]=[]){
  const repetitions=reps.map(r=>({...summarize(frames,r,s),maxBack:back.filter(v=>v.t>=r.start&&v.t<=r.end).reduce<{t:number;angle:number}|null>((a,b)=>a&&a.angle>=b.angle?a:b,null)}))
  const times=reps.filter(r=>r.complete).map(r=>r.end-r.start)
  return {version:'1.4',backMethod:'spine-contour-v2',model:'MediaPipe Pose Landmarker Full (float16/1)',id,name,date,settings:s.exercise==='powerClean'?{...s,depth:null,up:null,down:null}:s,duration,timeUnit:'s',side:s.view==='side'?(side?'右侧':'左侧'):null,
    sampleCount:frames.length,visibilityThreshold:.6,repetitions, durationRange:times.length<2?null:Math.max(...times)-Math.min(...times),
    unavailable:[...(s.view==='side'?['左右对称性']:['矢状面角和深度']),'自动判断杠铃离地','腰椎曲率',...(s.exercise==='powerClean'?['实际接触杠铃的瞬间','杠速与爆发功率','自动区分地面 / 悬垂或全蹲翻']:[])]}
}
export type Report=ReturnType<typeof report>
export function upgradeReport(r:Report):Report{
  if(r.version==='1.3'||r.version==='1.4')return r
  const convert=<T extends {key:Metric;value:number|null}>(m:T):T=>({...m,value:m.value!=null&&(m.key==='hip'||m.key==='knee')?180-m.value:m.value})
  return {...r,version:'1.3',settings:upgradeSettings(r.settings),repetitions:r.repetitions.map(p=>({...p,peaks:p.peaks.map(convert),catchAngles:p.catchAngles?.map(convert)}))}
}
