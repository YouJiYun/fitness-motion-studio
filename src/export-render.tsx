import {colors,pro} from './palette'
import {createOverlay,jointLabels,upperJoints} from './export-overlay'
import {joints} from './sync'
import {faultPins} from './fault-pins'
import {phase,type Frame,type Rep,type Settings} from './engine'
import type {AlertBarPoint,MotionAlert} from './alerts'
import {alertLanes,atFrame,contain,layout,type Format,type Rect} from './export-layout'

export type ExportInput={
  url?:string;blob?:Blob;name:string;w:number;h:number;duration:number
  frames:readonly Frame[];reps:readonly Rep[];settings:Settings;side:number
  barPoints:readonly AlertBarPoint[];alerts:readonly MotionAlert[];upper?:boolean
}
const ink:string=pro.ink,muted=pro.secondary,accent=pro.blue,warn=pro.warning,notice=pro.notice
const labels={...jointLabels,backAngle:'背弧'}
const palette={...colors,backAngle:pro.back}
const font=pro.font
function text(c:CanvasRenderingContext2D,s:string,x:number,y:number,size:number,color=ink,max?:number,bold=false){
  c.fillStyle=color;c.font=`${bold?'600':'400'} ${size}px ${font}`;c.fillText(s,x,y,max)
}
function box(c:CanvasRenderingContext2D,r:Rect,color:string){
  c.fillStyle=color;c.fillRect(r.x,r.y,r.w,r.h)
}
function line(c:CanvasRenderingContext2D,x:number,y:number,X:number,Y:number,color:string,w=1){
  c.beginPath();c.moveTo(x,y);c.lineTo(X,Y);c.strokeStyle=color;c.lineWidth=w;c.stroke()
}
export function renderer(input:ExportInput,format:Format,transparentShot=false){
  const {frames,settings,side,duration}=input
  const L=layout(format), {stage,panel}=L,fit=contain(stage,input.w,input.h)
  // Align the native shot to chroma samples. Canvas clipping, source placement
  // and the FFmpeg scale must all refer to exactly the same pixels.
  const even=(n:number)=>Math.round(n/2)*2
  const shot=transparentShot?{x:even(fit.x),y:even(fit.y),w:Math.max(2,even(fit.w)),h:Math.max(2,even(fit.h))}:fit
  const canvas=document.createElement('canvas'),fixed=document.createElement('canvas')
  canvas.width=fixed.width=L.width;canvas.height=fixed.height=L.height
  const c=canvas.getContext('2d',{alpha:transparentShot,willReadFrequently:transparentShot})!,s=fixed.getContext('2d',{alpha:false})!
  const overlay=createOverlay(shot,input.barPoints,side,settings.view==='side',!!input.upper,colors)
  const keys=input.upper?upperJoints:joints
  const curves=[...keys,'backAngle'] as const
  const graph={x:panel.x+38,y:panel.y+169,w:panel.w-60,h:panel.h-310}
  const tx=(t:number)=>graph.x+Math.max(0,Math.min(1,t/duration))*graph.w
  const gy=(v:number)=>graph.y+graph.h*(1-Math.max(0,Math.min(180,v))/180)
  const alertY=graph.y+graph.h+56
  const val=(f:Frame,k:typeof curves[number])=>k==='backAngle'?f.backAngle:f.values[k]
  box(s,{x:0,y:0,w:L.width,h:L.height},pro.canvas);box(s,stage,pro.stage)
  s.beginPath();s.roundRect(panel.x,panel.y,panel.w,panel.h,18);s.fillStyle=pro.panel;s.fill()
  text(s,'衡动 · 动作复盘',24,38,23,accent,undefined,true)
  text(s,input.name,24,76,27,ink,L.width-270,true)
  text(s,`${{squat:'深蹲',deadlift:'硬拉',powerClean:'高翻'}[settings.exercise]}  /  ${settings.view==='side'?'侧面':'正面'}  ·  30 FPS`,L.width-250,73,18,muted,225)
  text(s,`${input.upper?'上肢':'下肢'}三关节与体表背弧   /   °`,panel.x+18,panel.y+100,21,ink,undefined,true)
  curves.forEach((k,i)=>{
    const cell=(panel.w-32)/4,x=panel.x+16+i*cell
    s.beginPath();s.roundRect(x,panel.y+111,cell-5,36,9);s.fillStyle=pro.elevated;s.fill()
    s.beginPath();s.arc(x+10,panel.y+129,3,0,Math.PI*2);s.fillStyle=palette[k];s.fill()
  })
  for(const n of [0,90,180]){
    text(s,String(n),panel.x+4,gy(n)+4,12,muted)
    line(s,graph.x,gy(n),graph.x+graph.w,gy(n),pro.grid)
  }
  const pins=faultPins(input.alerts,frames,keys,duration)
  for(const {alert:a,color} of pins){
    box(s,{x:tx(a.start),y:graph.y,w:Math.max(1,tx(a.end)-tx(a.start)),h:graph.h},color+'18')
  }
  for(const k of curves){
    let prev:Frame|undefined
    for(const f of frames){
      const v=val(f,k)
      if(v==null||!Number.isFinite(v)||f.people!==1){prev=undefined;continue}
      const estimate=k!=='backAngle'&&f.estimated?.[k]
      if(prev&&f.t-prev.t<=(k==='backAngle'?.4:.16)&&prev.interval===f.interval){
        s.setLineDash(estimate?[5,3]:[])
        line(s,tx(prev.t),gy(val(prev,k)!),tx(f.t),gy(v),palette[k],2.7);s.setLineDash([])
      }else{box(s,{x:tx(f.t)-1,y:gy(v)-1,w:2,h:2},palette[k])}
      prev=f
    }
  }
  let lastLabel=-Infinity
  for(const pin of [...pins].sort((a,b)=>a.x-b.x)){
    const x=tx(pin.alert.peak),y=Math.max(graph.y+7,gy((94-pin.y)/.43))
    s.beginPath();s.arc(x,y,4.5,0,Math.PI*2);s.fillStyle=pin.color;s.fill()
    if(x-lastLabel>52){
      text(s,pin.label,Math.min(x+5,graph.x+graph.w-46),Math.min(y+16,graph.y+graph.h-2),14,pin.color,46)
      lastLabel=x
    }
  }
  const lanes=alertLanes(input.alerts),laneH=Math.min(25,36/Math.max(lanes.count,1))
  text(s,`问题区间  ${input.alerts.length}    ◆ 峰值`,panel.x+18,alertY-10,17,muted)
  box(s,{x:graph.x,y:alertY,w:graph.w,h:36},pro.canvas)
  for(const {a,lane} of lanes.items){
    const color=a.level==='warning'?warn:notice,y=alertY+lane*laneH,px=tx(a.peak),py=y+laneH/2,r=Math.min(6,laneH/2)
    box(s,{x:tx(a.start),y:y+1,w:Math.max(2,tx(a.end)-tx(a.start)),h:Math.max(1,laneH-2)},color+'90')
    s.fillStyle=color;s.beginPath();s.moveTo(px,py-r);s.lineTo(px+r,py);s.lineTo(px,py+r);s.lineTo(px-r,py);s.closePath();s.fill()
  }
  text(s,'0 s',graph.x,alertY+55,14,muted)
  text(s,`${duration.toFixed(2)} s`,graph.x+graph.w-55,alertY+55,14,muted)
  text(s,'本机生成  /  体表参考链非实测椎骨；缺少证据处留空。',24,L.height-11,14,muted)
  return {canvas,shot,draw(video:HTMLVideoElement|null,t:number,signal:AbortSignal){
    signal.throwIfAborted()
    c.drawImage(fixed,0,0)
    if(video)c.drawImage(video,shot.x,shot.y,shot.w,shot.h)
    else c.clearRect(shot.x,shot.y,shot.w,shot.h)
    const f=atFrame(frames,t),idx=input.reps.findIndex(r=>r.start<=t&&t<=r.end),rep=input.reps[idx]
    const active=input.alerts.filter(a=>t>=a.start&&t<=a.end),first=active.find(a=>a.level==='warning')??active[0]
    overlay(c,f,t,rep,active)
    if(first){
      const label=`${first.level==='warning'?'优先复核':'观察提醒'} · ${first.evidence}`,color=first.level==='warning'?warn:notice
      c.font=`600 17px ${font}`;const width=Math.min(stage.w-20,c.measureText(label).width+22)
      c.beginPath();c.roundRect(stage.x+10,stage.y+10,width,32,16);c.fillStyle='#141418eb';c.fill()
      text(c,label,stage.x+21,stage.y+32,17,color,width-18,true)
      box(c,{x:graph.x,y:alertY,w:graph.w,h:36},color+'35')
    }
    text(c,`${t.toFixed(2)} s   /   ${idx<0?'间隔':`第 ${idx+1} 次`}  ·  ${phase(rep,t,settings.exercise)}`,panel.x+18,panel.y+35,23,ink,panel.w-36,true)
    text(c,first?`△ ${first.joint} · ${first.evidence}  (${active.length})`:'此刻无已触发提醒',panel.x+18,panel.y+66,18,first?(first.level==='warning'?warn:notice):muted,panel.w-36)
    curves.forEach((k,i)=>{
      const v=f?.people===1?val(f,k):null,approx=k==='backAngle'||f?.estimated?.[k]
      const cell=(panel.w-32)/4
      text(c,`${labels[k]} ${v==null||!Number.isFinite(v)?'—':(approx?'≈':'')+Math.round(v)+'°'}`,panel.x+34+i*cell,panel.y+135,16,ink,cell-26,true)
    })
    line(c,tx(t),graph.y-5,tx(t),graph.y+graph.h+3,ink,1.8)
    line(c,tx(t),alertY,tx(t),alertY+36,ink,1.5)
  }}
}
