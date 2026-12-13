import {visible,type Frame,type Rep} from './engine.ts'
import {joints} from './sync.ts'
import type {AlertBarPoint,MotionAlert} from './alerts.ts'
import type {Rect} from './export-layout.ts'

export const poseLinks=[[0,1],[1,2],[2,3],[3,7],[0,4],[4,5],[5,6],[6,8],[9,10],[11,12],[11,23],[12,24],[23,24],[11,13],[13,15],[12,14],[14,16],[15,17],[15,19],[15,21],[17,19],[16,18],[16,20],[16,22],[18,20],[23,25],[25,27],[24,26],[26,28],[27,29],[27,31],[29,31],[28,30],[28,32],[30,32]]
const ids=[...new Set(poseLinks.flat())]
export const upperJoints=['shoulder','elbow','trunk'] as const
export const jointLabels={hip:'髋',knee:'膝',ankle:'踝',shoulder:'肩',elbow:'肘',trunk:'躯干'}
type Palette=Record<keyof typeof jointLabels,string>
type XY={x:number;y:number}
type Ctx=CanvasRenderingContext2D
const halo='#12202c',white='#F1F5F9',warning='#fb7185',notice='#fbbf24',tau=Math.PI*2
const font='"Microsoft YaHei","PingFang SC",sans-serif'
const valid=(q:XY|undefined)=>!!q&&Number.isFinite(q.x)&&Number.isFinite(q.y)
const clamp=(v:number,lo:number,hi:number)=>Math.max(lo,Math.min(v,hi))
const segment=(c:Ctx,a:XY,b:XY,w:number,h:number)=>{c.moveTo(a.x*w,a.y*h);c.lineTo(b.x*w,b.y*h)}
function stroke(c:Ctx,color:string,width:number){c.strokeStyle=color;c.lineWidth=width;c.stroke()}
function dot(c:Ctx,x:number,y:number,r:number,fill?:string,border?:string){
  c.beginPath();c.arc(x,y,r,0,tau)
  if(fill){c.fillStyle=fill;c.fill()}
  if(border)stroke(c,border,1)
}
function hotColor(active:readonly MotionAlert[],joint:string){
  let color:string|undefined
  for(const a of active)if(a.joint.includes(joint)){if(a.level==='warning')return warning;color=notice}
  return color
}
export function angleGlyphs(f:Frame,w:number,h:number,side:number,upper:boolean){
  const sh=11+side,hi=23+side,kn=25+side,an=27+side,el=13+side
  const size=Math.max(9,Math.min(w,h)*.044),radius=size*1.25,bw=size*4.9,bh=size*1.4
  const glyphs:{key:keyof Palette;label:string;x:number;y:number;a:number;delta:number;radius:number;size:number;lx:number;ly:number;bw:number;bh:number}[]=[]
  if(f.people!==1)return glyphs
  for(const key of upper?upperJoints:joints){
    const v=f.values[key]
    if(v==null||!Number.isFinite(v))continue
    const [parent,j,child]={hip:[sh,hi,kn],knee:[hi,kn,an],ankle:[kn,an,31+side],shoulder:[hi,sh,el],elbow:[sh,el,15+side],trunk:[sh,hi,sh]}[key]
    if(![parent,j,child,...(key==='ankle'?[29+side]:[])].every(i=>visible(f.points[i])))continue
    const {x:ox,y:oy}=f.points[j],x=ox*w,y=oy*h
    const dir=(p:XY)=>Math.atan2((p.y-oy)*h,(p.x-ox)*w)
    const tail=f.spineNodes?.[1]
    const a=key==='trunk'?-Math.PI/2:dir(key==='hip'&&tail&&valid(tail)?tail:f.points[parent]),b=dir(f.points[child])
    const delta=Math.atan2(Math.sin(b-a),Math.cos(b-a)),bisect=a+delta*.5+Math.PI,gutter=radius+size*.7
    const lx=clamp(x+Math.cos(bisect)*(gutter+bw*.5)-bw*.5,0,w-bw)
    let ly=clamp(y+Math.sin(bisect)*(gutter+bh*.5)-bh*.5,0,h-bh)
    for(const q of glyphs)if(Math.abs(q.lx-lx)<bw&&Math.abs(q.ly-ly)<bh)ly=clamp(q.ly+(ly>=q.ly?bh:-bh),0,h-bh)
    glyphs.push({key,label:`${jointLabels[key]} ${f.estimated?.[key]?'≈':''}${Math.round(v)}°`,x,y,a,delta,radius,size,lx,ly,bw,bh})
  }
  return glyphs
}
function drawPose(c:Ctx,f:Frame,w:number,h:number,side:number,sideView:boolean,upper:boolean,active:readonly MotionAlert[],palette:Palette){
  const p=f.points,estimated=(j:number)=>p[j]?.inferred&&!p[j]?.betweenObserved
  const show=(j:number)=>visible(p[j])&&(!sideView||(!(j>=1&&j<=6||j===9||j===10)&&(j<11||j%2!==side||!estimated(j)&&p[j].visibility>=.75&&(j<27||f.floor==null||p[j].y<=f.floor))))
  const nodes=f.spineNodes?.length===5&&f.spineNodes.every(valid)?f.spineNodes:undefined
  const bones=poseLinks.filter(([a,b])=>show(a)&&show(b)&&!(nodes&&(a===11&&b===23||a===12&&b===24)))
  c.beginPath();for(const [a,b] of bones)segment(c,p[a],p[b],w,h)
  stroke(c,halo,4)
  for(const [a,b] of bones){
    const inferred=estimated(a)||estimated(b),near=a%2!==side
    c.globalAlpha=inferred?.78:near?.95:.48;c.setLineDash(inferred?[2,2]:[])
    c.beginPath();segment(c,p[a],p[b],w,h);stroke(c,white,near?2:1.2)
  }
  c.globalAlpha=1;c.setLineDash([])
  if(nodes){
    const color=hotColor(active,'背')??((f.backAngle??0)>=15?'#FB7185':'#38BDF8')
    c.beginPath();c.moveTo(nodes[0].x*w,nodes[0].y*h)
    for(let i=1;i<5;i++){
      const a=nodes[i-1],q=nodes[i],prev=nodes[Math.max(0,i-2)],next=nodes[Math.min(4,i+1)]
      c.bezierCurveTo((a.x+(q.x-prev.x)/6)*w,(a.y+(q.y-prev.y)/6)*h,(q.x-(next.x-a.x)/6)*w,(q.y-(next.y-a.y)/6)*h,q.x*w,q.y*h)
    }
    stroke(c,halo,4);stroke(c,color,2.8)
    c.beginPath()
    for(const j of [11+side,show(7+side)?7+side:0])if(show(j))segment(c,nodes[4],p[j],w,h)
    stroke(c,color,1.6)
    for(const q of nodes)dot(c,q.x*w,q.y*h,Math.max(w,h)*.0042,color,'#102231')
    if(f.backAngle!=null&&Number.isFinite(f.backAngle)){
      const label=`背弧 ≈${Math.round(f.backAngle)}°`,x=Math.max(3,nodes[2].x*w-w*.20),y=Math.max(h*.04,nodes[2].y*h-h*.045)
      c.font=`${Math.min(w,h)*.035}px ${font}`;c.strokeStyle='#142b30';c.lineWidth=3;c.strokeText(label,x,y)
      c.fillStyle=hotColor(active,'背')??(f.backAngle>=15?'#FB7185':'#A78BFA');c.fillText(label,x,y)
    }
  }
  for(const j of ids)if(show(j))dot(c,p[j].x*w,p[j].y*h,Math.max(w,h)*.0035,estimated(j)?undefined:white,estimated(j)?'#e4edf5':'#152728')
  for(const g of angleGlyphs(f,w,h,side,upper)){
    const color=hotColor(active,jointLabels[g.key])??palette[g.key]
    c.beginPath();c.arc(g.x,g.y,g.radius,g.a,g.a+g.delta,g.delta<0);stroke(c,color,g.size*.16)
    c.beginPath();c.roundRect(g.lx,g.ly,g.bw,g.bh,g.size*.32);c.fillStyle='#11242b';c.fill();stroke(c,color,g.size*.07)
    c.fillStyle=color;c.font=`${g.size}px ${font}`;c.fillText(g.label,g.lx+g.size*.28,g.ly+g.bh-g.size*.28)
  }
}
const stops=[[0,249,115,22],[.1,250,204,21],[.35,34,211,238],[.65,74,222,128]]
export function trailColor(speed:number){
  let i=1
  while(i<stops.length-1&&speed>stops[i][0])i++
  const a=stops[i-1],b=stops[i],u=clamp((speed-a[0])/(b[0]-a[0]),0,1)
  return '#'+[1,2,3].map(j=>Math.round(a[j]+(b[j]-a[j])*u).toString(16).padStart(2,'0')).join('')
}
const barValid=(p:AlertBarPoint|undefined)=>!!p&&Number.isFinite(p.t)&&valid(p)&&p.x>=0&&p.x<=1&&p.y>=0&&p.y<=1
const connected=(a:AlertBarPoint,b:AlertBarPoint)=>barValid(a)&&barValid(b)&&!b.start&&b.t>a.t&&b.t-a.t<=.18&&a.source===b.source
export function trailGeometry(points:readonly AlertBarPoint[],w:number,h:number){
  return points.map((p,i)=>{
    const a=points[i-1]
    if(!a||!connected(a,p))return null
    const prev=i>1&&connected(points[i-2],a)?points[i-2]:a,next=i+1<points.length&&connected(p,points[i+1])?points[i+1]:p
    const control=(lo:number,hi:number,v:number)=>clamp(v,Math.min(lo,hi),Math.max(lo,hi))
    return {x:a.x*w,y:a.y*h,c1x:control(a.x,p.x,a.x+(p.x-prev.x)/6)*w,c1y:control(a.y,p.y,a.y+(p.y-prev.y)/6)*h,
      c2x:control(a.x,p.x,p.x-(next.x-a.x)/6)*w,c2y:control(a.y,p.y,p.y-(next.y-a.y)/6)*h,endX:p.x*w,endY:p.y*h,
      color:trailColor(Math.abs(next.y-prev.y)/(next.t-prev.t))}
  })
}
export function createOverlay(shot:Rect,points:readonly AlertBarPoint[],side:number,sideView:boolean,upper:boolean,palette:Palette){
  const {w,h}=shot,segments=trailGeometry(points,w,h)
  // Bake already-faded segments once, rather than replaying the full history on every frame.
  const past=points.length?document.createElement('canvas'):null
  if(past){past.width=Math.ceil(w);past.height=Math.ceil(h)}
  const history=past?.getContext('2d')
  let baked=0
  function drawSegment(c:Ctx,i:number,alpha:number,showIsland:boolean){
    const s=segments[i],p=points[i]
    if(!s){
      if(showIsland&&barValid(p))dot(c,p.x*w,p.y*h,Math.max(1,w*.004),'#ffb745')
      return
    }
    c.globalAlpha=alpha;c.beginPath();c.moveTo(s.x,s.y);c.bezierCurveTo(s.c1x,s.c1y,s.c2x,s.c2y,s.endX,s.endY)
    stroke(c,halo,4);stroke(c,s.color,2.6);c.globalAlpha=1
  }
  return (c:Ctx,f:Frame|undefined,t:number,rep:Rep|undefined,active:readonly MotionAlert[])=>{
    c.save()
    try{
      c.translate(shot.x,shot.y);c.beginPath();c.rect(0,0,w,h);c.clip();c.lineCap='round'
      if(f?.people===1)drawPose(c,f,w,h,side,sideView,upper,active,palette)
      if(!history||!past)return
      const since=rep?rep.start:t-3.5
      if(baked&&points[baked-1].t>=since){history.clearRect(0,0,past.width,past.height);baked=0}
      history.lineCap='round'
      while(baked<points.length&&points[baked].t<since){drawSegment(history,baked,.2,!segments[baked+1]);baked++}
      if(baked)c.drawImage(past,0,0)
      let i=baked
      for(;i<points.length&&points[i].t<=t;i++)drawSegment(c,i,1,!segments[i+1]||points[i+1].t>t)
      const last=points[i-1]
      if(last&&barValid(last)&&t-last.t<=.12){
        if(last.r!=null&&Number.isFinite(last.r)&&last.r>0)dot(c,last.x*w,last.y*h,last.r*w,undefined,'#ffb745')
        dot(c,last.x*w,last.y*h,Math.max(2,w*.008),'#ffb745')
      }
    }finally{c.restore()}
  }
}
