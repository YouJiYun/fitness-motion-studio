import {useContext,useState} from 'react'
import {BackContext} from './back-review'
import {Angles} from './joints'
import { metrics, visible, type Frame, type Metric } from './engine'

export function Blueprint(){
  const pose=[[109,40],[104,59],[82,103],[126,110],[106,155],[133,158],[127,74],[156,81]]
  const links=[[1,2],[2,3],[3,4],[4,5],[1,6],[6,7]]
  return <svg viewBox="0 0 220 195" aria-label="侧面深蹲拍摄示意，非检测结果" className="blueprint">
    <defs><pattern id="grid" width="15" height="15" patternUnits="userSpaceOnUse"><path d="M 15 0 L 0 0 0 15" fill="none" stroke="#92b9bc" strokeWidth=".45" opacity=".29"/></pattern></defs>
    <rect width="220" height="195" fill="url(#grid)"/><g stroke="#76e0c3" fill="none" opacity=".5"><path d="M44 60V32h27m75 0h27v28M44 134v29h27m102-27v27h-27"/><path strokeDasharray="3 5" d="M24 111h174M106 23v153"/></g>
    <ellipse cx="106" cy="161" rx="50" ry="3" fill="#6ff2c3" opacity=".16"/>
    <g stroke="#9baab3" strokeWidth="13" strokeLinecap="round" fill="none" opacity=".6"><path d="m99 62-24 41 36 11-22 40 22 2m-13-93 16 17 26 8"/></g>
    <g stroke="#4d6c70" strokeLinecap="round" strokeLinejoin="round" fill="none"><path strokeWidth="21" d="m104 62-22 41"/><path strokeWidth="15" d="m82 103 44 7-20 45 27 3"/><path strokeWidth="10" d="m104 59 23 15 29 7"/></g>
    <circle cx="109" cy="40" r="13" fill="#80999a"/><path d="m104 59 4-10" stroke="#80999a" strokeWidth="9"/>
    {links.map(([a,b])=><line key={`${a}${b}`} x1={pose[a][0]} y1={pose[a][1]} x2={pose[b][0]} y2={pose[b][1]} stroke="#6ff3bf" strokeWidth="2"/>)}
    {pose.slice(1).map(([x,y],i)=><circle key={i} cx={x} cy={y} r={i<4?3.5:2.5} fill="#b9ffdf" stroke="#25ad88"/>)}
    <g stroke="#91d2c3" fill="none" strokeWidth=".7"><path d="m82 103-19-11H26m100 18 19 9h43"/></g>
    <g fill="#9acdc5" fontSize="7" fontFamily="monospace"><text x="26" y="88">HIP</text><text x="167" y="115">KNEE</text><text x="75" y="183" letterSpacing="2">SIDE VIEW</text></g>
  </svg>
}
const links=[[0,1],[1,2],[2,3],[3,7],[0,4],[4,5],[5,6],[6,8],[9,10],[11,12],[11,23],[12,24],[23,24],[11,13],[13,15],[12,14],[14,16],[15,17],[15,19],[15,21],[17,19],[16,18],[16,20],[16,22],[18,20],[23,25],[25,27],[24,26],[26,28],[27,29],[27,31],[29,31],[28,30],[28,32],[30,32]]
export function Skeleton({frame,w,h,side=0,upper=false}:{frame?:Frame;w:number;h:number;side?:number;upper?:boolean}){
  const back=useContext(BackContext),curve=back?.info.current,angle=back?.info.angle
  if(!frame||frame.people!==1)return null
  const p=frame.points, ids=[...new Set(links.flat())]
  const estimated=(j:number)=>p[j]?.inferred&&!p[j]?.betweenObserved
  const draw=(j:number)=>visible(p[j])&&(!(back?.sideView)||(!(j>=1&&j<=6||j===9||j===10)&&(j<11||j%2!==side||!estimated(j)&&p[j].visibility>=.75&&(j<27||frame.floor==null||p[j].y<=frame.floor))))
  const color=(frame.backAngle??0)>=15?'#FB7185':'#38BDF8'
  const path=(pts:{x:number;y:number}[])=>pts.map((q,i)=>{if(!i)return `M${q.x*w},${q.y*h}`
    const a=pts[i-1],prev=pts[Math.max(0,i-2)],next=pts[Math.min(pts.length-1,i+1)]
    return `C${(a.x+(q.x-prev.x)/6)*w},${(a.y+(q.y-prev.y)/6)*h} ${(q.x-(next.x-a.x)/6)*w},${(q.y-(next.y-a.y)/6)*h} ${q.x*w},${q.y*h}`
  }).join(' ')
  const nodes=frame.spineNodes,head=draw(7+side)?p[7+side]:draw(0)?p[0]:null
  const bones=links.filter(([a,b])=>draw(a)&&draw(b)&&!(nodes&&(a===11&&b===23||a===12&&b===24)))
  const bone=(a:number,b:number)=>`M${p[a].x*w},${p[a].y*h} L${p[b].x*w},${p[b].y*h}`
  return <svg className="overlay" viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
    <path d={bones.map(([a,b])=>bone(a,b)).join(' ')} className="motionHalo" vectorEffect="non-scaling-stroke"/>
    {bones.map(([a,b])=><path key={`${a}-${b}`} d={bone(a,b)} fill="none" stroke="#F1F5F9" strokeLinecap="round" opacity={estimated(a)||estimated(b)?.78:a%2!==side?.95:.48} strokeDasharray={estimated(a)||estimated(b)?'2 2':undefined} vectorEffect="non-scaling-stroke" strokeWidth={a%2!==side?2:1.2}/>)}
    {curve&&<path data-back="surface" d={path(curve.edge)} stroke="#A78BFA" opacity=".7" fill="none" strokeWidth="1" vectorEffect="non-scaling-stroke"/>}
    {nodes&&<g data-spine={frame.spineCalibrated?'contour':'neutral'}><title>髋至颈胸五点参考链，非实测椎骨</title><path d={path(nodes)} className="motionHalo" vectorEffect="non-scaling-stroke"/><path d={path(nodes)} stroke={color} strokeWidth="2.8" fill="none" vectorEffect="non-scaling-stroke"/>{[p[11+side],head].map((q,i)=>q&&<path key={i} d={`M${nodes[4].x*w},${nodes[4].y*h} L${q.x*w},${q.y*h}`} stroke={color} strokeWidth="1.6" vectorEffect="non-scaling-stroke"/>)}{nodes.map((q,i)=><circle key={i} cx={q.x*w} cy={q.y*h} r={Math.max(w,h)*.0042} stroke="#102231" fill={color}/>)}</g>}
    {ids.filter(draw).map(i=><circle key={i} data-joint={i} cx={p[i].x*w} cy={p[i].y*h} r={Math.max(w,h)*.0035} stroke={estimated(i)?'#e4edf5':'#152728'} fill={estimated(i)?'none':'#F1F5F9'}/>)}
    {nodes&&frame.backAngle!=null&&<text x={Math.max(3,nodes[2].x*w-w*.20)} y={Math.max(h*.04,nodes[2].y*h-h*.045)} fontSize={Math.min(w,h)*.035} fill={frame.backAngle>=15?'#FB7185':'#A78BFA'} stroke="#142b30" strokeWidth="3" paintOrder="stroke">背弧 ≈{Math.round(frame.backAngle)}°</text>}
    <Angles frame={frame} w={w} h={h} side={side} upper={upper}/>
  </svg>
}
function worldPoint(f:Frame|undefined,i:number){const p=f?.world?.[i];return !!(f?.people===1&&p&&[p.x,p.y,p.z].every(Number.isFinite)&&(p.inferred||p.visibility>=.6&&!f.points[i].inferred)&&visible(f.points[i])&&!f.points[i].manual)}
export function hasWorld(f?:Frame){return links.some(([a,b])=>worldPoint(f,a)&&worldPoint(f,b))}
export function World({frame,reason,action,act}:{frame?:Frame;reason:string;action?:string;act:()=>void}){
  const [yaw,rotate]=useState(20),[pitch,tilt]=useState(0),a=yaw*Math.PI/180,b=pitch*Math.PI/180
  const raw=frame?.world,p=raw?.map(({x,y,z})=>[150+118*(Math.cos(a)*x+Math.sin(a)*z),155+118*(y*Math.cos(b)-(Math.cos(a)*z-Math.sin(a)*x)*Math.sin(b))])
  const ok=(i:number)=>worldPoint(frame,i),available=hasWorld(frame)
  const shown=p?.filter((_,i)=>ok(i))??[],xs=shown.map(q=>q[0]),ys=shown.map(q=>q[1])
  const left=Math.min(...xs),top=Math.min(...ys),w=Math.max(...xs)-left,h=Math.max(...ys)-top,extent=Math.max(115,w*1.18,h*1.18)
  let backPath='',worldNodes:number[][]=[],headLink=''
  if(frame?.spineOffsets&&raw&&([11,23].every(ok)||[12,24].every(ok))){
    const midpoint=(i:number,j:number)=>({x:(raw[i].x+raw[j].x)/2,y:(raw[i].y+raw[j].y)/2,z:(raw[i].z+raw[j].z)/2})
    const dominant=[11,23].every(ok)?0:1,H=ok(23)&&ok(24)?midpoint(23,24):raw[23+dominant],S=ok(11)&&ok(12)?midpoint(11,12):raw[11+dominant],D={x:S.x-H.x,y:S.y-H.y,z:S.z-H.z},T=ok(11)&&ok(12)?{x:raw[12].x-raw[11].x,y:raw[12].y-raw[11].y,z:raw[12].z-raw[11].z}:{x:0,y:0,z:0},N={x:T.y*D.z-T.z*D.y,y:T.z*D.x-T.x*D.z,z:T.x*D.y-T.y*D.x},len=Math.hypot(D.x,D.y,D.z),nl=Math.hypot(N.x,N.y,N.z)
    worldNodes=frame.spineOffsets.map((off,i)=>{const s=i/4,offset=nl>.01?len*off/nl:0,x=H.x+s*D.x+N.x*offset,y=H.y+s*D.y+N.y*offset,z=H.z+s*D.z+N.z*offset
      return [150+118*(Math.cos(a)*x+Math.sin(a)*z),155+118*(y*Math.cos(b)-(Math.cos(a)*z-Math.sin(a)*x)*Math.sin(b))]})
    backPath=worldNodes.map(([x,y],i)=>`${i?'L':'M'}${x},${y}`).join(' ')
    const tip=worldNodes[4],ear=[7+dominant,0].find(ok)
    if(ear!=null&&p){const neck=[tip[0]+.2*(p[ear][0]-tip[0]),tip[1]+.2*(p[ear][1]-tip[1])];worldNodes[4]=neck;backPath=worldNodes.map(([x,y],i)=>`${i?'L':'M'}${x},${y}`).join(' ');headLink=`M${p[11+dominant].join(',')} L${neck.join(',')} L${p[ear].join(',')}`}
  }
  return <section className="worldPane" aria-label="三维骨架视图"><h2>三维骨架 {raw?.some(p=>p.inferred)&&<small>≈ 含短窗时序估计</small>}</h2><div className="inspectSurface">{available?<svg role="img" aria-label="可旋转三维骨架" viewBox={`${left+(w-extent)/2} ${top+(h-extent)/2} ${extent} ${extent}`}>
    {p&&links.filter(([i,j])=>ok(i)&&ok(j)).map(([i,j])=><line key={`${i}-${j}`} x1={p[i][0]} y1={p[i][1]} x2={p[j][0]} y2={p[j][1]} stroke="#F1F5F9" strokeWidth={i===11&&j===23||i===12&&j===24?.6:2}/>)}{p&&p.map(([x,y],i)=>ok(i)&&<circle key={i} cx={x} cy={y} r="2.2" fill="#fff"/>)}{backPath&&<g stroke={(frame?.backAngle??0)>=15?'#FB7185':'#38BDF8'}><path d={backPath} fill="none" strokeWidth="2.5"/><path d={headLink} fill="none" strokeWidth="1.5"/>{worldNodes.map(([x,y],i)=><circle key={i} cx={x} cy={y} r="2" fill="#38BDF8"/>)}</g>}
  </svg>:<div className="worldEmpty"><b>{reason}</b>{action&&<button onClick={act}>{action}</button>}</div>}</div>{available&&<div className="rotations"><label>旋转<input type="range" min="-180" max="180" value={yaw} onChange={e=>rotate(+e.target.value)}/></label><label>俯仰<input type="range" min="-60" max="60" value={pitch} onChange={e=>tilt(+e.target.value)}/></label></div>}<p className="hint">{available&&`采样 ${frame!.t.toFixed(3)} s · `}虚线将二维背侧轮廓示意投影到躯干平面，不是实测三维脊椎。</p></section>
}
export function Plot({frames,metric,time,duration,seek}:{frames:Frame[];metric:Metric;time:number;duration:number;seek:(n:number)=>void}){
  const vals=frames.flatMap(f=>f.values[metric]===null?[]:[f.values[metric]!])
  const low=Math.min(0,...vals),high=Math.max(1,...vals),x=(t:number)=>38+t/Math.max(duration,.01)*534,y=(v:number)=>106-(v-low)/(high-low)*88
  let prev=-Infinity
  const path=frames.map(f=>{const v=f.values[metric];if(v===null){prev=-Infinity;return ''}const cmd=f.t-prev>.32?'M':'L';prev=f.t;return `${cmd}${x(f.t)},${y(v)}`}).join(' ')
  return <div><svg viewBox="0 0 600 130" className="chart" role="img" aria-label={`${metrics[metric][0]}随时间变化；使用视频进度条定位`} onClick={e=>{const box=e.currentTarget.getBoundingClientRect();seek(Math.max(0,Math.min(duration,((e.clientX-box.left)/box.width*600-38)/534*duration)))}}>
    {[0,.5,1].map(n=><g key={n}><line x1="38" x2="572" y1={18+88*n} y2={18+88*n} stroke="#dce4e8" strokeDasharray="3 4"/><text x="1" y={22+88*n}>{vals.length?(high-(high-low)*n).toFixed(metric==='depth'||metric==='width'||metric==='offset'?1:0):'—'}</text></g>)}
    <path d={path} fill="none" stroke="#08836c" strokeWidth="2.4"/>{frames.length>0&&<line x1={x(time)} x2={x(time)} y1="8" y2="106" stroke="#ee9c59"/>}
    <text x="38" y="125">0 s</text><text x="539" y="125">{duration.toFixed(1)} s</text>
  </svg>{!vals.length&&<small>暂无可用测量，不以零代替缺失。</small>}</div>
}
