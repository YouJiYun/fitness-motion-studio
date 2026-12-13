import {visible,type Exercise,type Frame,type Metric,type Rep,type View} from './engine.ts'

/** backAngle is in degrees relative to standing; held values must carry the original backT. */
export type AlertFrame=Frame&{backAngle?:number|null;backT?:number;interpolated?:boolean}
export type CurvePoint={t:number;angle:number|null;breakBefore?:boolean}
/** Only feed accepted plate tracks, not hand/wrist or shaft proxy tracks. r is radius / image width. */
export type AlertBarPoint={t:number;x:number;y:number;r?:number|null;start?:boolean;source?:string;confidence?:number}
export type MotionAlert={
  id:string;code:string;joint:string;phase:string;level:'notice'|'warning';start:number;end:number;peak:number;
  value:number;unit:string;evidence:string;rule:string;hint:string;samples:number;rep:number|null
}
type Reading={value:number;evidence:string;score:number;unit:string}
type Row={t:number;reading:Reading|null}
const reading=(v:number,text:string,score=v,unit='°'):Reading=>({value:v,evidence:text,score,unit})
const deg=(v:number)=>`${v.toFixed(1)}°`
const finite=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)
const eps=1e-7
const direct=(f:Frame,i:number)=>visible(f.points[i])&&!f.points[i].inferred
const valid=(f:AlertFrame)=>f.people===1&&f.detectedPeople==null&&!f.interpolated&&!f.quality.includes('视角')
function sorted<T extends {t:number}>(xs:readonly T[]){
  return [...new Map(xs.filter(x=>finite(x.t)).map(x=>[x.t,x])).values()].sort((a,b)=>a.t-b.t)
}
function nearest<T extends {t:number}>(xs:T[],t:number,limit:number){
  let l=0,h=xs.length
  while(l<h){const m=(l+h)>>1;if(xs[m].t<t)l=m+1;else h=m}
  const a=xs[l-1],b=xs[l],p=!a?b:!b||t-a.t<=b.t-t?a:b
  return p&&Math.abs(t-p.t)<=limit+eps?p:undefined
}
const median=(xs:number[])=>xs.sort((a,b)=>a-b)[Math.floor(xs.length/2)]
const deps:Partial<Record<Metric,number[]>>={knee:[23,25,27],hip:[11,23,25],trunk:[11,23],elbow:[11,13,15],depth:[23,25]}

export function buildAlerts(frames:readonly AlertFrame[],reps:readonly Rep[],exercise:Exercise,view:View,side:number,w:number,h:number,
  barPoints:readonly AlertBarPoint[]=[],curves?:readonly CurvePoint[]):MotionAlert[]{
  const all=sorted(frames),out:MotionAlert[]=[]
  if(!all.length||!(w>0&&h>0)||(side!==0&&side!==1))return out
  function metric(f:AlertFrame,k:Metric){
    const ids=k==='width'?[25,26,27,28]:(deps[k]??[]).map(i=>i+side)
    const v=f.values[k]
    return valid(f)&&(!f.estimated?.[k]||k==='hip'&&f.spineCalibrated===true)&&ids.every(i=>direct(f,i))&&finite(v)?v:NaN
  }
  function facing(f:AlertFrame){
    const signs:number[]=[]
    for(const [a,b,min] of [[29+side,31+side,.02],[7+side,0,.008]]){
      if(direct(f,a)&&direct(f,b)&&Math.abs(f.points[b].x-f.points[a].x)>=min)signs.push(Math.sign(f.points[b].x-f.points[a].x))
    }
    return signs.length&&signs.every(s=>s===signs[0])?signs[0]:0
  }
  let rep:number|null=null
  function emit(code:string,joint:string,phase:string,rule:string,hint:string,rows:Row[],options:{gap?:number;mark?:number;startMark?:boolean;keyTolerance?:number;level?:MotionAlert['level']}={}){
    let run:Row[]=[]
    const atMark=options.mark==null?undefined:nearest(rows,options.mark,options.keyTolerance??.055)
    function flush(){
      if(run.length<3){run=[];return}
      const lo=run[0].t,hi=run[run.length-1].t
      const covers=options.mark==null||atMark&&run.includes(atMark)&&(options.startMark||lo<=options.mark+eps&&hi>=options.mark-eps)
      if(hi-lo>=.1-eps&&covers){
        const best=run.reduce((a,b)=>a.reading!.score>=b.reading!.score?a:b)
        const {value,evidence,unit}=best.reading!
        out.push({id:`${code}:${rep??'-'}:${run[0].t}`,code,joint,phase,level:options.level??(/lean|early-hip|setup|catch-depth|clean-elbow|squat-width|bottom-back/.test(code)?'warning':'notice'),start:run[0].t,end:run.at(-1)!.t,
          peak:best.t,value,evidence,unit,rule,hint,samples:run.length,rep})
      }
      run=[]
    }
    for(const row of rows){if(!row.reading||row.t-(run.at(-1)?.t??row.t)>(options.gap??.12)+eps)flush();if(row.reading)run.push(row)}
    flush()
  }
  const rows=(fs:AlertFrame[],test:(f:AlertFrame)=>Reading|null)=>fs.map(f=>({t:f.t,reading:valid(f)?test(f):null}))
  if(view==='front'){
    if(exercise==='squat')emit('squat-width','膝','正面观察','膝距 / 踝距 < 0.82','核对双足位置和膝的投影轨迹；二维宽度不能确定膝外翻。',rows(all,f=>{
      const v=metric(f,'width');return v<.82?reading(v,`膝距 / 踝距 ${v.toFixed(2)}`,-v,'倍踝距'):null
    }))
    return out
  }
  const rawCurves:readonly CurvePoint[]=curves??all.flatMap(f=>finite(f.backT)&&finite(f.backAngle)?[{t:f.backT,angle:f.backAngle}]:[])
  const surfaceOK=(f:AlertFrame)=>metric(f,'trunk')>=20
  const arcs=sorted(rawCurves).map(c=>{const f=nearest(all,c.t,.06);return {...c,angle:f&&surfaceOK(f)?c.angle:null}})
  // The contour detector runs slower than pose. Count its timestamps, not the pose frames displaying it.
  const arcRows=(cs:typeof arcs,fn:(v:number)=>Reading|null)=>{
    const result:Row[]=[];let i=0,prev=-Infinity
    for(const c of cs){
      while(i<all.length&&all[i].t<c.t){
        if(all[i].t>prev&&!surfaceOK(all[i]))result.push({t:all[i].t,reading:null})
        i++
      }
      if(c.breakBefore)result.push({t:c.t,reading:null})
      result.push({t:c.t,reading:finite(c.angle)?fn(c.angle):null});prev=c.t
    }
    return result
  }
  for(const [threshold,level] of [[15,'notice'],[20,'warning']] as const){
    emit('back-'+threshold,'背部体表','侧面观察',`相对站立的体表等效弧度 ≥ ${threshold}°`,'先核对衣物、护腰和直立基线。若确有非预期躯干变化，可降低负重练习稳定起始姿态；不要从体表判断椎骨或腹压。',
      arcRows(arcs,v=>v>=threshold?reading(v,`相对体表弧度 ${deg(v)}`):null),{gap:.24,level})
  }
  const bars=sorted(barPoints)
  for(const [index,r] of reps.entries()){
    if(!(r.start<r.turn&&r.turn<r.end)||(!r.manual&&!r.complete&&exercise!=='powerClean'))continue
    rep=index+1
    const clean=exercise==='powerClean',squat=exercise==='squat',ext=r.extension
    if(clean&&!(finite(ext)&&r.start<ext&&ext<r.turn))continue
    const fs=all.filter(f=>f.t>=r.start-eps&&f.t<=r.end+eps)
    const range=(a:number,b:number)=>fs.filter(f=>f.t>=a-eps&&f.t<=b+eps)
    const key=(t:number,k:Metric)=>{const f=nearest(fs,t,.055);return f?metric(f,k):NaN}
    const bottom=r.turn,top=clean?ext!:r.turn
    const sides=range(bottom-.22,bottom+.22),k0=key(bottom,'knee')
    const bottomRows=(fn:(f:AlertFrame,k:number)=>Reading|null)=>rows(sides,f=>{
      const k=metric(f,'knee');return Math.abs(k-k0)<=8?fn(f,k):null
    })
    if(squat){
      emit('squat-depth','膝 / 髋','底部','底部膝 > 105° 且相对深度 < −0.12','先确认本组是否要求更深；若需要，在无痛可控的范围内屈髋屈膝，再复核底部位置。',bottomRows((f,k)=>{
        const d=metric(f,'depth');return k>105&&d<-.12?reading(k,`膝 ${deg(k)}，深度 ${d.toFixed(2)} 倍股长`):null
      }),{mark:bottom})
      emit('squat-lean','躯干 / 胫','下蹲与起立','躯干倾角 > 48° 或躯干比胫骨多倾 > 22°','结合站距与肢段比例核对倾角；若前倾不是预期，试着让胸口和髋一起上移，不必强求躯干竖直。',rows(fs,f=>{
        const tr=metric(f,'trunk'),a=f.points[27+side],k=f.points[25+side]
        const sh=direct(f,25+side)&&direct(f,27+side)&&a.y>k.y&&Math.hypot((a.x-k.x)*w,(a.y-k.y)*h)>=5?Math.atan2(Math.abs(a.x-k.x)*w,(a.y-k.y)*h)*180/Math.PI:NaN
        const excess=Math.max(tr-48,finite(sh)?tr-sh-22:-Infinity)
        return excess>0?reading(excess===tr-48?tr:tr-sh,`躯干 ${deg(tr)}${finite(sh)?`，躯干−胫倾 ${deg(tr-sh)}`:''}`,excess):null
      }))
      const mid=(r.start+bottom)/2,initial=arcs.filter(c=>Math.abs(c.t-mid)<=.34&&c.t>r.start&&c.t<bottom-.15&&finite(c.angle))
      const base=finite(k0)&&initial.length>=3&&nearest(initial,mid,.12)&&initial.every((c,i)=>!i||c.t-initial[i-1].t<=.24+eps)?median(initial.map(c=>c.angle!)):NaN
      emit('squat-bottom-back','背部体表','底部','体表弧度 ≥ 16° 且较下降中段增加 ≥ 8°','对照下降中段，排除衣物褶皱与遮挡，勿把体表变化直接判成骨盆后倾。',
        arcRows(arcs.filter(c=>c.t>=r.start&&c.t<=r.end&&Math.abs(c.t-bottom)<=.36),v=>v>=16&&v-base>=8?reading(v,`体表 ${deg(v)}，增加 ${deg(v-base)}`):null),
        {gap:.24,mark:bottom,keyTolerance:.10})
    }else{
      // Automatic body-event segmentation cannot establish a floor setup or an actual catch.
      {
        emit(`${exercise}-${r.manual?'setup':'setup-candidate'}`,'膝 / 髋',r.manual?'起始':'身体起始候选',clean?'起始膝 < 90° 或深度 > 0':'起始膝 < 95° 或深度 ≥ −0.04','核对身体起始、髋高与原片中的杠片。不从骨架判断杠铃离地瞬间。',rows(range(r.start,Math.min(top,r.start+.20)),f=>{
          const k=metric(f,'knee'),d=metric(f,'depth')
          const low=k<(clean?90:95)
          return low||(clean?d>0:d>=-.04)?reading(low?k:d,`${finite(k)?`膝 ${deg(k)} `:''}${finite(d)?`深度 ${d.toFixed(2)} 倍股长`:''}`,low?1+(clean?90:95)-k:d-(clean?0:-.04),low?'°':'倍股长'):null
        }),{mark:r.start,startMark:true})
      }
      if(!clean){
        emit('deadlift-straight-knee','膝 / 躯干','拉起','膝 > 152° 且躯干倾角 > 55°','复核起始时是否已适度屈膝，再对照教练设定。',rows(range(r.start,Math.min(top,r.start+.20)),f=>{
          const k=metric(f,'knee'),tr=metric(f,'trunk');return k>152&&tr>55?reading(k,`膝 ${deg(k)}，躯干 ${deg(tr)}`):null
        }))
        emit('deadlift-lockout','髋 / 躯干','最高位','解剖向后倾 ≥ 12° 且髋内角 ≥ 170°','从侧面回看最高位；镜像不会改变解剖前后方向。',rows(sides,f=>{
          const hip=metric(f,'hip'),dir=facing(f),s=f.points[11+side],p=f.points[23+side]
          if(!dir||!finite(metric(f,'trunk'))||s.y>=p.y)return null
          const lean=Math.atan2(-dir*(s.x-p.x)*w,(p.y-s.y)*h)*180/Math.PI
          return lean>=12&&hip>=170?reading(lean,`向后 ${deg(lean)}，髋 ${deg(hip)}`):null
        }),{mark:top})
      }else{
        {
          for(const straight of [false,true]){
            emit((straight?'clean-catch-straight':'clean-catch-depth')+(r.manual?'':'-candidate'),'膝 / 髋',r.manual?'人工承接观察':'承接候选（未确认）',straight?'承接膝 > 155°':'承接膝 < 95° 或深度 > 0.02','核对是否在这一帧承接；比较接杠高度及屈膝缓冲，不自动认定杠与身体接触。',rows(range(Math.max(top,bottom-.15),bottom+.15),f=>{
              const k=metric(f,'knee'),d=metric(f,'depth')
              return (straight?k>155:k<95||d>.02)?reading(straight||k<95?k:d,`${finite(k)?`膝 ${deg(k)} `:''}${finite(d)?`深度 ${d.toFixed(2)} 倍股长`:''}`,straight?k:k<95?1+95-k:d-.02,straight||k<95?'°':'倍股长'):null
            }),{mark:bottom})
          }
        }
        emit('clean-elbow','肘','伸展之前','伸展前直接可见的肘内角 < 145°','慢放对照展髋、伸膝和屈肘的先后；若早拉手臂，可用轻负重练习先伸展、再下潜翻肘。',rows(range(r.start,top).filter(f=>f.t<top),f=>{
          const v=metric(f,'elbow');return v<145?reading(v,`肘 ${deg(v)}`,-v):null
        }))
        for(const k of ['hip','knee'] as const){
          const win=range(r.start,Math.min(top+.10,bottom)),label=k==='hip'?'髋':'膝'
          // A single better-observed extension invalidates the "maximum below" claim.
          const vs=win.map(f=>metric(f,k))
          if(!vs.length||vs.some((v,i)=>!finite(v)||v>=152||(i>0&&win[i].t-win[i-1].t>.12+eps))||
            !nearest(win,r.start,.055)||!nearest(win,top,.055))continue
          const crest=win.filter(f=>f.t>=top-.16-eps)
          if(!crest.length||Math.max(...crest.map(f=>metric(f,k)))<Math.max(...vs))continue
          emit('clean-extension-'+k,label,'伸展峰',`拉起至伸展峰附近最大${label}内角 < 152°`,'回看身体伸展峰及所标时刻。',rows(crest,f=>reading(metric(f,k),`${label}最大内角 ${deg(metric(f,k))}`)),{mark:top})
        }
      }
    }
    const begin=squat?bottom:r.start,finish=squat?r.end:top
    const ref=range(begin-.10,begin+.10)
    const paired=ref.filter(f=>finite(metric(f,'knee'))&&finite(metric(f,'trunk')))
    if(paired.length>=3&&nearest(paired,begin,.055)){
      const k=median(paired.map(f=>metric(f,'knee'))),tr=median(paired.map(f=>metric(f,'trunk')))
      emit(`${exercise}-early-hip`,'膝 / 躯干',squat?'起立早期':clean?'一拉早期':'拉起早期','较起点膝伸 ≥ 15° 且躯干前倾增加 ≥ 10°','对照肩和髋的上升时序；如果髋先上窜并非预期，可降低负重，练习胸口与髋同步上移。',rows(range(begin,begin+.5*(finish-begin)),f=>{
        const dk=metric(f,'knee')-k,dt=metric(f,'trunk')-tr,dir=facing(f)
        return dk>=15&&dt>=10&&dir*(f.points[11+side].x-f.points[23+side].x)>0?reading(dt,`膝伸 +${deg(dk)}，前倾 +${deg(dt)}`):null
      }))
    }
    if(!squat){
      const path=bars.filter(p=>p.t>=r.start-.06&&p.t<=top)
      const anchor=nearest(path,r.start,.06)
      const good=(p:AlertBarPoint)=>(p.source==null||p.source==='side-ring')&&finite(p.r)&&p.r>0&&p.r<.5&&p.x>=0&&p.x<=1&&p.y>=0&&p.y<=1&&(p.confidence==null||p.confidence>=.8)
      if(!anchor||!good(anchor))continue
      const origin=nearest(fs,anchor.t,.06),dir=origin&&valid(origin)&&finite(metric(origin,'trunk'))?facing(origin):0
      if(!dir)continue
      const data:Row[]=[],th=clean?.45:.35
      let prev=anchor
      for(const p of path){if(p.t<=anchor.t)continue
        if(p.start||p.t-prev.t>.18+eps||!good(p)||Math.abs(p.r!/anchor.r!-1)>.20)break
        const f=nearest(fs,p.t,.055),drift=dir*(p.x-anchor.x)/(2*anchor.r!)
        if(!clean&&f&&direct(f,25+side)&&p.y<f.points[25+side].y)break
        data.push({t:p.t,reading:f&&finite(metric(f,'trunk'))&&facing(f)===dir&&drift>th?reading(drift,`向前 ${drift.toFixed(2)} 倍片径`,drift,'倍片径'):null})
        prev=p
      }
      emit(`${exercise}-bar`,'杠铃','拉起轨迹',`相对起始片心向前 > ${th} 倍片径`,'检查相机是否固定及片心是否连续跟踪。',data)
    }
  }
  return out.filter(a=>a.code!=='back-15'||!out.some(b=>b.code==='back-20'&&b.start<=a.peak&&b.end>=a.peak)).sort((a,b)=>a.start-b.start||a.peak-b.peak||a.code.localeCompare(b.code))
}
