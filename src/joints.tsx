import {useContext,useMemo} from 'react'
import {BackContext,BackTrace} from './back-review'
import {visible,phase,type Frame,type Rep,type Settings} from './engine'
import {descent,joints} from './sync'
import {faultPins,activatePeak} from './fault-pins'
import type {MotionAlert} from './alerts'
export const colors={hip:'#FBBF24',knee:'#34D399',ankle:'#60A5FA',shoulder:'#FBBF24',elbow:'#2DD4BF',trunk:'#818CF8'}
const names={hip:'髋',knee:'膝',ankle:'踝',shoulder:'肩',elbow:'肘',trunk:'躯干'}
export function Angles({frame:f,w,h,side,upper}:{frame?:Frame;w:number;h:number;side:number;upper:boolean}){
  if(!f||f.people!==1||!w||!h)return null
  const p=f.points.map(v=>({x:v.x*w,y:v.y*h})),sh=11+side,hi=23+side,kn=25+side,an=27+side,el=13+side
  const font=Math.max(9,Math.min(w,h)*.044),radius=font*1.25,boxes:{x:number;y:number}[]=[]
  const dir=(a:number,b:number)=>Math.atan2(p[b].y-p[a].y,p[b].x-p[a].x)
  return <>{(upper?['shoulder','elbow','trunk'] as const:joints).map(k=>{
    const v=f.values[k];if(v==null)return null
    const j={hip:hi,knee:kn,ankle:an,shoulder:sh,elbow:el,trunk:hi}[k],{x,y}=p[j]
    let a=0,b=0
    if(k==='ankle'){a=dir(an,kn);b=dir(an,31+side)}
    else if(k==='trunk'){a=-Math.PI/2;b=dir(hi,sh)}
    else if(k==='shoulder'){a=dir(sh,hi);b=dir(sh,el)}
    else{const [parent,child]=k==='hip'?[sh,kn]:k==='knee'?[hi,an]:[sh,15+side];a=dir(j,parent);b=dir(j,child)}
    if(k==='hip'&&f.spineNodes){const q=f.spineNodes[1];a=Math.atan2(q.y*h-y,q.x*w-x)}
    const delta=Math.atan2(Math.sin(b-a),Math.cos(b-a)),x1=x+radius*Math.cos(a),y1=y+radius*Math.sin(a),x2=x+radius*Math.cos(b),y2=y+radius*Math.sin(b)
    const bw=font*4.9,bh=font*1.4,bisect=a+delta*.5+Math.PI,gutter=radius+font*.7
    const lx=Math.max(0,Math.min(w-bw,x+Math.cos(bisect)*(gutter+bw*.5)-bw*.5))
    let ly=Math.max(bh,Math.min(h-1,y+Math.sin(bisect)*(gutter+bh*.5)+bh*.5))
    for(const q of boxes)if(Math.abs(q.x-lx)<bw&&Math.abs(q.y-ly)<bh)ly=Math.min(h-1,Math.max(bh,q.y+(ly>=q.y?bh:-bh)))
    boxes.push({x:lx,y:ly})
    return <g key={k} data-angle={k} stroke={colors[k]}><path d={`M${x1} ${y1} A${radius} ${radius} 0 0 ${delta>0?1:0} ${x2} ${y2}`} fill="none" strokeWidth={font*.16}/><g className="angleCapsule" style={{transform:`translate(${lx}px,${ly-bh}px)`}}><rect width={bw} height={bh} rx={font*.32} fill="#11242b" strokeWidth={font*.07}/><text x={font*.28} y={bh-font*.28} stroke="none" fill={colors[k]} fontSize={font}>{names[k]} {f.estimated?.[k]?'≈':''}{Math.round(v)}°</text></g></g>
  })}</>
}
export function Signals({frames,time,frame,reps,settings,duration,seek,upper,alerts=[],faultSeek=seek}:{frames:Frame[];time:number;frame?:Frame;reps:Rep[];settings:Settings;duration:number;seek:(n:number)=>void;upper:boolean;setUpper:(b:boolean)=>void;alerts?:MotionAlert[];faultSeek?:(n:number)=>void}){
  const back=useContext(BackContext)
  const i=reps.findIndex(r=>time>=r.start&&time<=r.end),r=reps[i],keys=upper?['shoulder','elbow','trunk'] as const:joints
  const pins=useMemo(()=>faultPins(alerts,frames,keys,duration),[alerts,frames,upper,duration])
  const sync=useMemo(()=>r?descent(frames,r,settings.exercise,settings.view):null,[r,frames,settings.exercise,settings.view]),row=sync?.rows.find(f=>f.t===frame?.t)
  const paths=useMemo(()=>keys.flatMap(k=>[false,true].map(estimate=>{
    const path:string[]=[];let end=-2;const xy=(f:Frame)=>`${(f.t/duration*600).toFixed(2)},${(94-f.values[k]!*.43).toFixed(2)}`
    for(let i=1;i<frames.length;i++){const a=frames[i-1],b=frames[i],same=a.interval!=null&&a.interval===b.interval;if(a.values[k]==null||b.values[k]==null||a.interval!==b.interval||b.t-a.t>(same?.6:.13)||Boolean(a.estimated?.[k]||b.estimated?.[k])!==estimate)continue
      if(end!==i-1)path.push(`M${xy(a)}`);path.push(`L${xy(b)}`);end=i}
    return {k,estimate,d:path.join(' ')}
  })),[frames,duration,upper])
  return <section className="signals"><div className="sigHead"><b>{i<0?'同步复盘曲线':`第 ${i+1} 次 · ${phase(r,time,settings.exercise)}`}</b><small>{frame?`${frame.interpolated?'帧间':'采样'} ${frame.t.toFixed(3)} s`:'无当前采样'}</small></div>
    <div className="sigValues">{keys.map(k=><span key={k} style={{borderColor:colors[k]}}>{names[k]} {frame?.values[k]==null?'—':`${frame.estimated?.[k]?'≈':''}${frame.values[k]!.toFixed(1)}°`}</span>)}</div>
    <svg viewBox="0 0 600 110" preserveAspectRatio="none" role="group" aria-label="同一时轴三条关节角度曲线" onClick={e=>{const b=e.currentTarget.getBoundingClientRect();seek((e.clientX-b.left)/b.width*duration)}}>
      {pins.map(p=><g key={p.alert.id}><rect x={p.start} width={Math.max(1,p.end-p.start)} height="103" fill={p.color} opacity={time>=p.alert.start&&time<=p.alert.end?.23:.12}/><line x1={p.start} x2={p.end} y1="1" y2="1" stroke={p.color}/></g>)}
      {[0,90,180].map(v=><g key={v}><line x2="600" y1={94-v*.43} y2={94-v*.43} stroke="#313746"/><text x="2" y={90-v*.43} fill="#a6aec2" fontSize="9">{v}°</text></g>)}{paths.map(({k,d,estimate},i)=><path key={i} d={d} fill="none" stroke={colors[k]} strokeDasharray={estimate?'3 2':undefined} strokeWidth="2"/>)}<line x1={time/duration*600} x2={time/duration*600} y2="103" stroke="white"/>
      {pins.map((p,i)=><g role="button" tabIndex={0} key={p.alert.id} className="faultPin" aria-label={`${p.label}，跳到 ${p.alert.peak.toFixed(2)} 秒`} onClick={e=>activatePeak(e,p.alert.peak,faultSeek)} onKeyDown={e=>activatePeak(e,p.alert.peak,faultSeek)}><title>{p.alert.evidence} · {p.alert.rule} · {p.alert.peak.toFixed(2)} s</title><circle cx={p.x} cy={p.y} r="7" fill="transparent"/><circle cx={p.x} cy={p.y} r="3.5" stroke="#11151d" fill={p.color}/>{(i===0||Math.abs(p.x-pins[i-1].x)>36)&&<text x={p.x>557?p.x-5:p.x+5} textAnchor={p.x>557?'end':'start'} y={p.y+3} fill={p.color} fontSize="9">{p.label}</text>}</g>)}
    </svg>
    <small>≈ / 空心关节：含遮挡推断。曲线包含已启用的估计值，不是全部直接观测。</small>
    {frame?.spineNodes&&<small> 髋：参考链尾段与股骨夹角（{frame.spineCalibrated?'体表校准':'中立参考'}，非实测椎骨）。</small>}
    {back?.sideView&&<BackTrace back={back.info} duration={duration} seek={seek}/>}
    {settings.exercise==='squat'&&<div>{sync?<><span>{row?`下降进度：${row.progress.map((v,i)=>`${names[joints[i]]} ${Math.round(v)}%`).join(' / ')}`:'选择下降段查看三关节进度。'}</span> <button onClick={()=>seek(sync.peak.t)}>最大进度差 {sync.peak.gap.toFixed(0)} 个百分点 · {sync.peak.t.toFixed(2)} s ↗</button><small>各自首次达到 50%：{sync.half.map((v,i)=>`${names[joints[i]]} ${v.toFixed(2)} s`).join(' / ')}。差异是描述，不是扣分。</small></>:<small>选中完整侧面深蹲重复且下降三关节连续可见、幅度足够时，显示进度差。</small>}</div>}
    {reps.length>0&&<div className="chips">{reps.map((r,j)=><button key={j} onClick={()=>seek(r.turn)}>第 {j+1} 次 · {r.turn.toFixed(2)} s</button>)}</div>}
    <details><summary>足部可见性与角度定义</summary><small>{[0,1].map(s=>`${s?'右':'左'}足：${frame?.people===1?[27,29,31].map((j,i)=>`${['踝','跟','尖'][i]}${frame.points[j+s]?.inferred?'推断':visible(frame.points[j+s])?'可见':'缺失'}`).join(' / '):'无单人证据'}`).join('；')}。髋角是躯干参考链尾段与股骨的投影内角；其余按髋–膝–踝、膝–踝–前脚尖、髋–肩–肘、肩–肘–腕取内角，直膝接近 180°。躯干是相对上垂线的倾角，背弧是侧面体表曲线相对直立的变化。均非椎体医学测量或通用合格标准。</small></details>
  </section>
}
