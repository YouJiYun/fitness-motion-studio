import {useState} from 'react'
import { ChevronRight, CirclePlus, Download, Save, ScanLine, Trash2 } from 'lucide-react'
import { metrics, phase, type Rep, type Report } from './engine'
import {score} from './quality'

export const exNames={squat:'徒手深蹲',deadlift:'传统硬拉',powerClean:'地面高翻'}
export const sec=(n:number)=>`${n.toFixed(2)} s`
export function download(r:Report){
  const url=URL.createObjectURL(new Blob([JSON.stringify({...r,quality:score(r)},null,2)],{type:'application/json'}))
  const a=document.createElement('a');a.href=url;a.download=`衡动-${r.name}-${r.id.slice(0,8)}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000)
}
export function ReportView({r,seek}:{r:Report;seek?:(n:number)=>void}){
  const [index,setIndex]=useState(0),i=Math.min(index,r.repetitions.length-1),rep=r.repetitions[i]
  const clean=r.settings.exercise==='powerClean'
  const q=score(r)
  return <><div className="statrow"><div><small>完整重复</small><strong>{r.repetitions.filter(x=>x.complete).length} <em>次</em></strong></div><div><small>{clean?'候选 / 不完整':'不完整片段'}</small><strong>{r.repetitions.filter(x=>!x.complete).length} <em>段</em></strong></div><div><small>完整重复时长极差</small><strong>{r.durationRange===null?'—':r.durationRange.toFixed(2)} <em>s</em></strong></div></div>
    {!rep?<p className="hint">尚无重复边界。{r.settings.view==='front'?'正面不使用侧面角度自动分段。':clean?'未找到连续的伸展、重新屈膝及起立证据，不猜测接杠时刻。':'深度不足以触发分段、起止不全或遮挡时可能没有自动结果。'}{seek?'可按原视频手动标记。':''}</p>:<>
    <div className="chips">{r.repetitions.map((p,j)=><button className={j===i?'chosen':''} key={j} onClick={()=>{setIndex(j);seek?.(p.start)}}>#{String(j+1).padStart(2,'0')} · {p.complete?'完整':clean&&!p.manual?'待确认':'不完整'}{p.manual?' · 手动':''}</button>)}</div>
    {clean?<><div className="fact"><ScanLine size={18}/><div><b>第 {i+1} 段 · {rep.manual?'人工标记':'身体运动候选（未确认）'}</b><p>{rep.manual?'点击时间回看原片。':'请核对是否地面起始及高位接杠，再进入手动校正。身体伸展不等于杠铃离地。'}</p></div></div>
      <div className="chips">{[['起始',rep.start],['伸展',rep.extension],['接杠观察',rep.turn],['起立结束',rep.end]].map(([name,t])=>typeof t==='number'&&<button key={name} disabled={!seek} onClick={()=>seek?.(t)}>{name} · {sec(t)}</button>)}</div>
      <div className="metriclist">{rep.catchAngles?.map(p=><button key={p.key} disabled={!seek||p.t===null} onClick={()=>p.t!==null&&seek?.(p.t)}><span>接杠时{metrics[p.key][0]}<small>{p.t===null?'需人工确认、侧面及连续可见帧':`实际采样 ${sec(p.t)}`}</small></span><b>{p.value===null?'—':p.value.toFixed(1)+'°'}</b><small>{p.status}</small></button>)}</div></>:
      rep.up&&rep.down&&<div className="fact"><ScanLine size={18}/><div><b>第 {i+1} 次 · {r.settings.exercise==='squat'?'下降 → 底部 → 上升':'身体上升 → 最高位 → 回落'}</b><p>{sec(rep.start)} – {sec(rep.end)}，下降 {sec(rep.down.value)}（{rep.down.status}），上升 {sec(rep.up.value)}（{rep.up.status}）。{!rep.complete&&'仅描述已观测片段。'}</p></div></div>}
    <div className="metriclist">{rep.peaks.map(p=><button key={p.key} disabled={!seek||p.t===null} onClick={()=>p.t!==null&&seek?.(p.t)}><span>{p.key==='hip'||p.key==='knee'?'最小':'最大'}{metrics[p.key][0]}<small>{p.t===null?'证据不足':`${phase(rep,p.t,r.settings.exercise)} · ${sec(p.t)}`}</small></span><b>{p.value===null?'—':p.value.toFixed(p.unit==='°'?1:2)} <small>{p.unit}</small></b><small>{p.status}</small>{seek&&<ChevronRight size={14}/>}</button>)}</div></>}
    <section className="quality"><h3>动作质量 · 个人目标达成</h3><strong>{q.value===null?'暂不评分':`${q.value} / 100`}</strong><p>可评覆盖 {q.checks.length}/{q.possible} 项（{Math.round(q.coverage*100)}%）。每个重复的每项目标等权；覆盖不足 60%、未设目标或无有效证据不打分。不是伤病或整体技术评分。</p>{q.checks.map((c,i)=><button key={i} disabled={!seek} onClick={()=>seek?.(c.t)}>{c.pass?'符合':'需复核'} · {c.label} · {sec(c.t)}：{c.note}</button>)}</section>
    {rep?.inferredFrameFraction!=null&&<p className="hint">本段 {Math.round(rep.inferredFrameFraction*100)}% 的采样含遮挡推断。估计不能代替直接观测。</p>}
    {rep?.maxBack&&(r.backMethod==='spine-contour-v2'?<button disabled={!seek} onClick={()=>seek?.(rep.maxBack!.t)}>本次最大已采样体表弧度 ≈{rep.maxBack.angle.toFixed(1)}° · {sec(rep.maxBack.t)}</button>:<p className="hint">此归档使用旧版背弧算法，不宜与新版数值比较。打开原片可重新核对。</p>)}
    {r.settings.view==='side'&&<p className="hint">腰背弧度来自侧面体表轮廓相对直立时的变化，并非逐节椎骨影像；衣物、护腰和视角会改变读数，不据此诊断或扣分。</p>}
    <p className="hint">拍摄限制：{r.side?`仅测可见${r.side}的二维投影；`:'正面仅描述双膝投影；'}{r.unavailable.join('、')}无法评估。时间单位 s，算法 v{r.version}。</p>
  </>
}
export function Editor({reps,time,duration,onChange,clean=false}:{reps:Rep[];time:number;duration:number;onChange:(r:Rep[])=>void;clean?:boolean}){
  const [idx,idxSet]=useState(-1),[v,set]=useState<Rep>({start:0,turn:0,end:0,complete:true,manual:true}),[err,error]=useState('')
  function select(i:number){idxSet(i);set(reps[i]??{start:0,turn:0,end:0,complete:true,manual:true});error('')}
  return <details className="editor"><summary>手动添加或修正重复边界</summary><p className="hint">播放或拖动视频至目标位置，可取当前时间。正面需手动分段。</p><select aria-label="要校正的重复" value={idx} onChange={e=>select(+e.target.value)}><option value="-1">添加一段重复</option>{reps.map((_,i)=><option value={i} key={i}>修正第 {i+1} 次</option>)}</select>
    {clean&&<p className="hint">核对地面起始、身体伸展、可见的高位接杠和站起。接杠观察点取首次可辨认的承接姿态；无法确认时不要建立该标记。</p>}
    <div className="bounds">{(clean?['start','extension','turn','end'] as const:['start','turn','end'] as const).map(k=><label key={k}>{({start:'开始',extension:'伸展',turn:clean?'接杠观察':'转换',end:'结束'})[k]} (s)<input type="number" step=".001" min="0" max={duration} value={v[k]??''} onChange={e=>set({...v,[k]:Number(e.target.value)})}/><button onClick={()=>set({...v,[k]:+time.toFixed(3)})}>取当前</button></label>)}</div>
    <label className="inline"><input type="checkbox" checked={v.complete} onChange={e=>set({...v,complete:e.target.checked})}/>完整重复</label>
    <div className="actions"><button onClick={()=>{
      if(!(v.start>=0&&v.start<v.turn&&v.turn<v.end&&v.end<=duration+.001)){error('必须满足：0 ≤ 开始 < 转换 < 结束 ≤ 视频时长。');return}
      if(clean&&(v.extension==null||v.extension<=v.start||v.extension>=v.turn)){error('必须满足：开始 < 伸展 < 接杠观察 < 结束。');return}
      const rest=reps.filter((_,i)=>i!==idx);if(rest.some(r=>v.start<r.end&&v.end>r.start)){error('时间与其他重复重叠。');return}
      onChange([...rest,{...v,manual:true}].sort((a,b)=>a.start-b.start));select(-1)
    }}><CirclePlus size={15}/>应用边界</button>{idx>=0&&<button onClick={()=>{onChange(reps.filter((_,i)=>i!==idx));select(-1)}}><Trash2 size={15}/>删除此段</button>}</div>{err&&<p role="alert">{err}</p>}</details>
}
export function ReportActions({r,save}:{r:Report;save?:(r:Report)=>void}){return <div className="actions">{save&&<button onClick={()=>save(r)}><Save size={16}/>归档评估报告</button>}<button onClick={()=>download(r)}><Download size={16}/>导出 JSON</button></div>}
