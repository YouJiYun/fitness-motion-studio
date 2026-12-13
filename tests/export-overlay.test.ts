import assert from 'node:assert/strict'
import test from 'node:test'
import {measure} from '../src/engine.ts'
import {withTrunk} from '../src/trunk.ts'
import {angleGlyphs,createOverlay,trailGeometry} from '../src/export-overlay.ts'
import {contain,layout} from '../src/export-layout.ts'
import type {MotionAlert} from '../src/alerts.ts'

function frame(){
  const points=Array.from({length:33},()=>({x:0,y:0,visibility:0}))
  for(const [i,x,y] of [[11,.4,.2],[13,.55,.3],[15,.6,.22],[23,.53,.45],[25,.65,.63],[27,.55,.81],[29,.52,.85],[31,.64,.85]]){
    points[i]={x,y,visibility:1}
  }
  return withTrunk(measure({points,people:1,t:0},1920,1080,'side',0),1920,1080,0,null,null)
}
const palette={hip:'gold',knee:'green',ankle:'blue',shoulder:'orange',elbow:'cyan',trunk:'purple'}
test('capsules use the included angle in source pixels in both layouts; missing evidence is never 0°',()=>{
  const f=frame()
  for(const mode of ['portrait','landscape'] as const){
    const {w,h}=contain(layout(mode).stage,1920,1080)
    for(const upper of [false,true]){
      const glyphs=angleGlyphs(f,w,h,0,upper)
      assert.equal(glyphs.length,3)
      for(const g of glyphs){
        assert.ok(Math.abs(Math.abs(g.delta)*180/Math.PI-f.values[g.key]!)<1e-8)
        assert.ok(g.lx>=0&&g.ly>=0&&g.lx+g.bw<=w&&g.ly+g.bh<=h)
      }
    }
  }
  f.points[29].visibility=0
  assert.deepEqual(angleGlyphs(f,640,360,0,false).map(g=>g.key),['hip','knee'])
  assert.deepEqual(angleGlyphs({...f,people:2},640,360,0,false),[])
})
test('draws five spine nodes, shorter arcs, warning-colored capsules and clips to the video origin',()=>{
  const calls:{name:string;args:number[];fill:string;stroke:string}[]=[]
  const ctx=new Proxy({fillStyle:'',strokeStyle:''},{get(obj,k){return k in obj?Reflect.get(obj,k):(...args:number[])=>calls.push({name:String(k),args,fill:obj.fillStyle,stroke:obj.strokeStyle})}}) as unknown as CanvasRenderingContext2D
  const shot=contain(layout('portrait').stage,1920,1080),draw=createOverlay(shot,[],0,true,false,palette)
  const measured={...frame(),spineCalibrated:true,backAngle:35}
  draw(ctx,measured,0,undefined,[{joint:'膝 / 髋',level:'warning'} as MotionAlert])
  assert.deepEqual(calls.find(c=>c.name==='translate')!.args,[shot.x,shot.y])
  assert.deepEqual(calls.find(c=>c.name==='rect')!.args,[0,0,shot.w,shot.h])
  assert.equal(calls.filter(c=>c.name==='quadraticCurveTo').length,1)
  assert.equal(calls.filter(c=>c.name==='fill'&&c.fill==='#38BDF8').length,5)
  assert.equal(calls.filter(c=>c.name==='stroke'&&c.stroke==='#fb7185').length,4)
  assert.equal(calls.filter(c=>c.name==='roundRect').length,3)
  assert.ok(!calls.some(c=>['fillText','strokeText'].includes(c.name)&&String(c.args[0]).includes('背弧')))
  const backNotice=[{joint:'背部体表',level:'notice'} as MotionAlert]
  calls.length=0
  draw(ctx,measured,0,undefined,backNotice)
  assert.equal(calls.filter(c=>c.name==='fill'&&c.fill==='#FB7185').length,5)
  calls.length=0
  draw(ctx,frame(),0,undefined,backNotice)
  assert.equal(calls.filter(c=>c.name==='fill'&&c.fill==='#38BDF8').length,5)
  calls.length=0
  draw(ctx,undefined,1,undefined,[])
  assert.ok(!calls.some(c=>['stroke','fill','fillText'].includes(c.name)))
})
test('trail colors vary continuously within a speed band and never bridge invalid samples or gaps',()=>{
  const p=(t:number,y:number,start=false)=>({t,x:.25,y,start})
  const track=[p(0,.1),p(.1,.116),p(.2,.14),p(.3,NaN),p(.4,.6),p(.5,.4,true),p(.6,.35),p(1,.2)]
  const s=trailGeometry(track,200,300)
  assert.deepEqual(s.map((v,i)=>v?i:null).filter(v=>v!=null),[1,2,6])
  // Both spans have the same neighborhood in a three-point run; compare a different in-band speed.
  const cmp=trailGeometry([p(0,.1),p(.1,.125)],200,300)[1]!
  assert.notEqual(s[1]!.color,cmp.color)
  assert.deepEqual([s[6]!.x,s[6]!.y,s[6]!.endX,s[6]!.endY],[50,120,50,105])
  assert.ok(s[6]!.c1y<=120&&s[6]!.c2y>=105)
})
