import {useEffect,useRef,useState,type MouseEvent} from 'react'
import {visible,type Frame} from './engine'
import type {Mark} from './device'
import {barCandidate,sameBar,movingBar,type Bar} from './bar'
const R=6
function patch(image:ImageData,x:number,y:number){
  const {width:w,height:h,data}=image
  if(x<R||y<R||x>=w-R||y>=h-R)return null
  const out:number[]=[]
  for(let dy=-R;dy<=R;dy+=2)for(let dx=-R;dx<=R;dx+=2){const i=((y+dy)*w+x+dx)*4;out.push(data[i],data[i+1],data[i+2])}return out
}
function follow(image:ImageData,x:number,y:number,ref:number[]){
  const scores:{x:number;y:number;d:number}[]=[]
  for(let dy=-16;dy<=16;dy+=2)for(let dx=-16;dx<=16;dx+=2){const p=patch(image,x+dx,y+dy);if(p)scores.push({x:x+dx,y:y+dy,d:p.reduce((s,v,i)=>s+Math.abs(v-ref[i]),0)/p.length})}
  scores.sort((a,b)=>a.d-b.d);const best=scores[0],alt=best&&scores.find(v=>Math.hypot(v.x-best.x,v.y-best.y)>4)
  return best&&alt&&best.d<29&&alt.d-best.d>1.4?best:null
}
const names=['左踝','右踝','左脚跟','右脚跟','左前脚尖','右前脚尖']
type Input={sourceKey?:string;video:HTMLVideoElement|null;frame?:Frame;time:number;fix:(t:number,i:number,x:number,y:number)=>boolean;marks:Mark[];onMarks:(m:Mark[])=>void}
export function useTracking({sourceKey,video,frame,time,fix,marks,onMarks}:Input){
  const [enabled,enable]=useState(false),[mode,setMode]=useState('bar'),[msg,tell]=useState('')
  const source=useRef<HTMLCanvasElement|null>(null),probe=useRef(0),[preview,show]=useState<{t:number;b:Bar}|null>(null)
  const active=useRef<{last:Mark;patch:number[]|null}|null>(null)
  const latest=useRef(marks);latest.current=marks
  function reset(){probe.current++;active.current=null;show(null);tell('点选原片中的杠片中心，或选择足部关节进行纠错。')}
  useEffect(()=>{reset();enable(false);setMode('bar');return()=>{probe.current++;active.current=null}},[sourceKey])
  function toggle(){reset();enable(!enabled);if(!enabled)video?.pause()}
  function pixels(v:HTMLVideoElement){
    const c=source.current??(source.current=document.createElement('canvas')),w=384,h=Math.max(1,Math.round(w*v.videoHeight/v.videoWidth))
    if(c.width!==w||c.height!==h){c.width=w;c.height=h}
    const ctx=c.getContext('2d',{willReadFrequently:true})!
    ctx.drawImage(v,0,0,w,h);return ctx.getImageData(0,0,w,h)
  }
  async function locate(){
    if(!video||!video.videoWidth||video.seeking)return
    const token=++probe.current;video.pause();active.current=null;show(null)
    const t=video.currentTime,current=pixels(video),{width:w,height:h}=current,candidate=barCandidate(current)
    if(!candidate){tell('杆中点不可确认：需要两侧相似的彩色片缘及连续杆身；侧视单片只能手动标记片心。');return}
    const check=document.createElement('video');check.muted=true;check.preload='auto';check.src=video.currentSrc
    const event=(name:string,trigger:()=>void)=>new Promise<void>((ok,no)=>{const done=()=>{clearTimeout(timer);check.removeEventListener(name,pass);check.removeEventListener('error',fail)},pass=()=>{done();ok()},fail=()=>{done();no(Error('无法读取邻帧'))},timer=setTimeout(fail,3500);check.addEventListener(name,pass);check.addEventListener('error',fail);trigger()})
    tell('正在核对两侧参照和邻帧运动…')
    try{
      await event('loadeddata',()=>check.load())
      let verified=false
      for(const dt of [-.15,.15,-.3,.3]){
        if(token!==probe.current||Math.abs(video.currentTime-t)>.025)return
        if(t+dt<=0||t+dt>=video.duration)continue
        await event('seeked',()=>{check.currentTime=t+dt});const other=pixels(check),b=barCandidate(other)
        if(!b||!movingBar(candidate,b,w,h))continue
        let changed=0,n=0
        for(let y=6;y<h-6;y+=6)for(let x=6;x<w-6;x+=6){if(x>w*.25&&x<w*.75)continue;const i=4*(y*w+x);if(Math.abs(other.data[i]-current.data[i])>15)changed++;n++}
        if(changed/n<.12){verified=true;break}
      }
      if(token!==probe.current||Math.abs(video.currentTime-t)>.025)return
      if(!verified){tell('杆中点不可确认：邻帧未验证同一根移动杠，未将静止器械架当作杠铃。');return}
      show({t,b:candidate})
      if(latest.current.some(m=>m.t>=t-.04)){tell('已显示候选杆中点；当前或后续已有轨迹，未覆盖或续写。');return}
      const last:Mark={...candidate.center,t,start:true,source:'auto-bar',bar:candidate};onMarks([...latest.current,last]);active.current={last,patch:null};tell('双侧片缘与杆身已定位。十字为估计杆中点，播放可继续跟踪。')
    }catch{if(token===probe.current)tell('邻帧解码失败，未保存自动标记。')}
    finally{check.removeAttribute('src');check.load()}
  }
  useEffect(()=>{
    const session=active.current
    if(!enabled||!session||!video||video.seeking||video.readyState<2)return
    const {last}=session,t=video.currentTime,dt=t-last.t
    if(dt<-.02||dt>.15){active.current=null;tell('轨迹已断开，可暂停后重新点选片心。');return}
    if(video.paused||dt<=.018)return
    const next=marks.findIndex(m=>m.t>last.t)
    if(next>=0&&marks[next].t<=t+.018){active.current=null;return}
    const image=pixels(video),w=image.width,h=image.height
    let m:Mark|undefined
    if(last.bar){const b=barCandidate(image);if(b&&sameBar(last.bar,b))m={...b.center,t,start:false,source:'auto-bar',bar:b}}
    else if(session.patch){const p=follow(image,Math.round(last.x*w),Math.round(last.y*h),session.patch);if(p)m={x:p.x/w,y:p.y/h,t,start:false}}
    if(!m){active.current=null;tell('跟踪不确定，轨迹已断开。请暂停并重新点选片心。');return}
    session.last=m;const updated=marks.slice();updated.splice(next<0?updated.length:next,0,m);onMarks(updated)
  },[enabled,video,time,marks,onMarks])
  function click(e:MouseEvent<HTMLVideoElement>){
    const v=e.currentTarget
    if(!enabled||v.seeking||v.readyState<2||!v.videoWidth)return
    const box=v.getBoundingClientRect(),k=Math.min(box.width/v.videoWidth,box.height/v.videoHeight),iw=v.videoWidth*k,ih=v.videoHeight*k
    const x=(e.clientX-box.left-(box.width-iw)/2)/iw,y=(e.clientY-box.top-(box.height-ih)/2)/ih
    if(!iw||!ih||x<0||x>1||y<0||y>1){tell('请点在原片内，黑边不作标记。');return}
    v.pause();reset();const t=v.currentTime
    if(mode!=='bar'){if(fix(t,+mode,x,y))tell(`${names[+mode-27]} · ${t.toFixed(3)} s，人工修正仅用于此二维采样帧。`);else tell('请在最近的真实单人采样画面上重新标记。');return}
    const image=pixels(v),p=patch(image,Math.round(x*image.width),Math.round(y*image.height))
    if(!p){tell('标记太靠近画面边缘，请重新定位。');return}
    const last={x,y,t,start:true},later=marks.findIndex(m=>m.t>t+.01&&m.start)
    onMarks([...marks.filter(m=>m.t<t-.01),last,...(later<0?[]:marks.slice(later))]);active.current={last,patch:p}
    tell('已点选片心。播放后追踪局部像素；遮挡或相似度不足时断线。')
  }
  const cursor=enabled?marks.filter(m=>Math.abs(time-m.t)<.05).at(-1):undefined
  const bar=preview&&Math.abs(time-preview.t)<.025?preview.b:cursor?.bar,w=video?.videoWidth??0,h=video?.videoHeight??0
  const overlay=enabled&&w>0&&h>0?<svg className="trackingOverlay overlay" viewBox={`0 0 ${w} ${h}`} aria-hidden="true" style={{pointerEvents:'none'}}>
    {bar&&<g fill="none" stroke="#64D2FF"><line x1={bar.left.x*w} y1={bar.left.y*h} x2={bar.right.x*w} y2={bar.right.y*h} vectorEffect="non-scaling-stroke" strokeWidth="2"/>{[bar.left,bar.right,bar.center].map((p,i)=><circle key={i} cx={p.x*w} cy={p.y*h} r={Math.max(w,h)*.009} vectorEffect="non-scaling-stroke" strokeWidth="2" stroke={i===2?'#FF9F0A':undefined}/>)}</g>}
    {mode!=='bar'&&frame?.people===1&&names.map((n,i)=>{const p=frame.points[27+i];return visible(p)&&<circle key={n} cx={p.x*w} cy={p.y*h} r={Math.max(w,h)*.007} fill={p.manual?'#FF9F0A':i%2?'#5AC8FA':'#30D158'}/>})}
  </svg>:null
  const tools=enabled?<div className="calibrationPanel"><div className="markTools"><select aria-label="标记类型" value={mode} onChange={e=>{reset();setMode(e.target.value)}}><option value="bar">新增或修正片心</option>{names.map((n,i)=><option key={i} value={i+27}>{n}</option>)}</select><button disabled={!video?.videoWidth} onClick={locate}>自动找杆中心</button><button onClick={()=>{reset();onMarks([]);tell('轨迹已清除。')}}>清除轨迹</button></div><small role="status">{msg}</small></div>:null
  return {enabled,toggle,click,overlay,tools}
}
