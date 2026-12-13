import {useState} from 'react'
import type {MotionAlert} from './alerts'
import type {Exercise} from './engine'

type Props={alerts:readonly MotionAlert[];seek:(seconds:number)=>void}
const time=(t:number)=>`${t.toFixed(2)} s`
const level=(a:MotionAlert)=>a.level==='warning'?'优先复核':'观察提醒'
const limits='每条提醒须持续至少 0.10 秒，并有至少 3 个独立真实采样。视角、可见性或阶段标记不足时不作判断；未列出提醒不代表通过。'
const reference={
 squat:'底部：膝 >105° 且深度 <−0.12 倍股长；躯干前倾 >48° 或比小腿多倾 >22°；起立早期膝伸 ≥15° 同时前倾增加 ≥10°；底部体表弧 ≥16° 且较下降中段增加 ≥8°；正面膝距 / 踝距 <0.82。',
 deadlift:'起始：膝 <95° 或深度 ≥−0.04 倍股长；膝 >152° 且前倾 >55°；早期膝伸 ≥15° 同时前倾增加 ≥10°；锁定向后倾 ≥12° 且髋 ≥170°；上升至膝高前端面向前偏移 >0.35 倍片径。',
 powerClean:'起始：膝 <90° 或髋低于膝；承接处膝 <95° 或深度 >0.02，或膝 >155°；伸展前可见肘 <145°；伸展最大髋或膝角 <152°；早期膝伸 ≥15° 同时前倾增加 ≥10°；相对起始片心向前偏移 >0.45 倍片径。'
}
const labels:Record<string,string>={'back-15':'体表背弧增大','back-20':'体表背弧明显增大','squat-width':'正面膝距缩窄','squat-depth':'底部深度偏浅','squat-lean':'躯干前倾较大','squat-bottom-back':'底部体表背弧增大','deadlift-setup':'起拉屈膝较深','powerClean-setup':'起始髋位偏低','deadlift-straight-knee':'起始屈膝较少','deadlift-lockout':'顶部后仰','clean-catch-straight':'接杠膝缓冲较少','clean-catch-depth':'接杠较深','clean-elbow':'伸展前屈肘','clean-extension-hip':'髋伸展峰偏小','clean-extension-knee':'膝伸展峰偏小','squat-early-hip':'起立初段臀先升','deadlift-early-hip':'起拉初段臀先升','powerClean-early-hip':'一拉臀先升','deadlift-bar':'起拉端面前漂','powerClean-bar':'端面前抛'}

export function AlertHud({alerts,time:now,seek}:Props&{time:number}){
  const active=alerts.filter(a=>now>=a.start&&now<=a.end).sort((a,b)=>Number(b.level==='warning')-Number(a.level==='warning'))
  const a=active[0]
  return <aside className={'alertHud '+(a?.level??'quiet')} aria-label="当前动作提醒">{a?<button onClick={()=>seek(a.peak)} title={`${a.rule}；${a.evidence}`}>△ {level(a)} · {labels[a.code.replace(/-candidate$/,'')]??a.joint} · {a.evidence}{active.length>1&&`（共 ${active.length} 条）`}</button>:<span>此刻无已触发提醒</span>}</aside>
}

export function AlertPanel({alerts,seek,exercise,checkedScope}:Props&{exercise?:Exercise;checkedScope?:string}){
  const [sort,setSort]=useState('level')
  const items=[...alerts].sort((a,b)=>(sort==='level'?Number(b.level==='warning')-Number(a.level==='warning'):sort==='joint'?a.joint.localeCompare(b.joint,'zh'):0)||a.start-b.start)
  return <section className="alertPanel" aria-label="分阶段量化提醒">
    <h3>问题复核</h3>
    {items.length===0?<p className={checkedScope?'reviewClear':''}>{checkedScope?`✓ ${checkedScope}未触发提醒；其他项目可能缺少证据。`:'当前可评证据不足，不判通过。'}</p>:<>
      <label>排序 <select value={sort} onChange={e=>setSort(e.target.value)}><option value="time">发生时间</option><option value="level">提醒级别</option><option value="joint">关节</option></select></label>
      <ol>{items.map(a=><li key={a.id} className={a.level}><button className="alertPeak" onClick={()=>seek(a.peak)} title="定位到证据峰值并以 0.25× 复核"><strong>{labels[a.code.replace(/-candidate$/,'')]??a.joint}</strong><time>{time(a.peak)} ↗</time></button>
        <small>{level(a)} · {a.rep!=null&&`第 ${a.rep} 次 · `}{a.phase}</small>
        <p>{a.evidence}<br/>复核线：{a.rule}</p>
        <small>{time(a.start)} – {time(a.end)} · {a.samples} 个独立采样</small><p>{a.hint}</p>
      </li>)}</ol>
    </>}
    <details><summary>复核标准与来源</summary><p>{limits} 侧面躯干倾角至少 20° 且轮廓证据连续时，才对照个人直立基线按 15° / 20° 分级提示。{exercise&&reference[exercise]}</p><small>动作观察背景：NSCA《Essentials of Strength Training and Conditioning》、<a href="https://pmc.ncbi.nlm.nih.gov/articles/PMC4262933/" target="_blank" rel="noreferrer">Myer 等：深蹲评估</a>、Escamilla 等（2000）：传统与相扑硬拉三维分析、<a href="https://www.catalystathletics.com/exercise/67/Power-Clean/" target="_blank" rel="noreferrer">Catalyst：Power Clean</a>。本软件阈值不等于这些机构认证的金标准。</small></details>
    <p className="hint">二维复核提示，不是医学诊断。衣物轮廓不能用于判断椎骨或腹压。</p>
  </section>
}
