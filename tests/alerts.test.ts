import test from 'node:test'
import assert from 'node:assert/strict'
import {buildAlerts,type AlertFrame,type AlertBarPoint} from '../src/alerts.ts'
import type {Exercise,Rep,View} from '../src/engine.ts'

const rep:Rep={start:0,turn:1,end:2,manual:true,complete:true}
const clean:Rep={...rep,extension:.7}
function frame(t:number,values:Partial<AlertFrame['values']>={}):AlertFrame{
  const points=Array.from({length:33},()=>({x:.5,y:.5,visibility:1}))
  points[11]={x:.56,y:.25,visibility:1};points[31].x=.58;points[27].y=.85
  return {t,people:1,quality:'可见',points,values:{hip:175,knee:140,elbow:160,trunk:20,depth:-.25,width:1,shoulder:null,ankle:null,offset:null,...values}}
}
const series=(fn:(t:number)=>Partial<AlertFrame['values']>)=>Array.from({length:41},(_,i)=>frame(i/20,fn(i/20)))
const analyze=(fs:AlertFrame[],ex:Exercise='squat',view:View='side',bars:AlertBarPoint[]=[],r=ex==='powerClean'?clean:rep)=>
  buildAlerts(fs,[r],ex,view,0,1000,800,bars)
const codes=(a:ReturnType<typeof analyze>)=>a.map(v=>v.code)

test('real bottom marker, two simultaneous conditions, sustained window and peak time',()=>{
  const fs=series(t=>({knee:t===1?112:110,depth:t>=.95&&t<=1.05?-.2:0}))
  const a=analyze(fs).find(a=>a.code==='squat-depth')!
  assert.deepEqual([a.start,a.peak,a.end,a.samples],[.95,1,1.05,3])
  fs.find(f=>f.t===1)!.values.depth=0
  assert.ok(!codes(analyze(fs)).includes('squat-depth'))
  assert.ok(!codes(analyze(series(t=>({knee:110,depth:t<1?-.3:0})))).includes('squat-depth'))
})
test('deduplicates timestamps; gaps, interpolation, estimated observations and wrong view cannot confirm',()=>{
  const check=(fs:AlertFrame[])=>codes(analyze(fs,'squat','front')).includes('squat-width')
  const f=(t:number)=>frame(t,{width:.70})
  assert.ok(check([f(.1),f(0),f(.05)]))
  assert.ok(!check([f(0),f(0),f(.1)]))
  assert.ok(!check([f(0),f(.04),f(.09)]))
  assert.ok(!check([f(0),f(.05),f(.3)]))
  for(const block of [(v:AlertFrame)=>{v.interpolated=true},(v:AlertFrame)=>{v.points[26].inferred='temporal'},(v:AlertFrame)=>{v.quality='视角不符或不确定'},(v:AlertFrame)=>{v.detectedPeople=0}]){
    const mid=f(.05);block(mid);assert.ok(!check([f(0),mid,f(.1)]))
  }
  assert.deepEqual(analyze(series(()=>({knee:70,trunk:65,width:.6})),'deadlift','front'),[])
})
test('curve gates use independent contour timestamps and severity needs its own sustained evidence',()=>{
  const fs=series(()=>({})).map(f=>({...f,backAngle:22,backT:.20}))
  const calc=(cs?:{t:number;angle:number}[])=>codes(buildAlerts(fs,[],'squat','side',0,1000,800,[],cs))
  assert.deepEqual(calc(),[])
  assert.deepEqual(calc([{t:.20,angle:17},{t:.36,angle:22},{t:.52,angle:18}]),['back-15'])
  assert.deepEqual(calc([]),[])
  const cs=[.32,.48,.64,.82,.98,1.16].map((t,i)=>({t,angle:i<3?7:20}))
  assert.ok(codes(buildAlerts(fs,[rep],'squat','side',0,1000,800,[],cs)).includes('squat-bottom-back'))
  assert.ok(!codes(buildAlerts(fs,[rep],'squat','side',0,1000,800,[],cs.slice(3))).includes('squat-bottom-back'))
})
test('early rise compares to actual phase baseline, not late ascent or a single spike',()=>{
  for(const ex of ['squat','deadlift','powerClean'] as const){
    const begin=ex==='squat'?1:0
    const get=(delay:number)=>codes(analyze(series(t=>t>=begin+delay?{knee:130,trunk:40}:{knee:112,trunk:27}),ex))
    assert.ok(get(.15).includes(`${ex}-early-hip`))
    assert.ok(!get(.7).includes(`${ex}-early-hip`))
  }
})
test('upright lockout rejects even sustained contaminated contours; a measured hinge needs three independent rows',()=>{
  const raw=[.1,.26,.42].map(t=>({t,angle:46}))
  for(const ex of ['deadlift','squat','powerClean'] as const){
    const alerts=(trunk:number,curves=raw)=>codes(buildAlerts(series(()=>({trunk,hip:trunk<18?175:110})),[],ex,'side',0,1000,800,[],curves))
    assert.deepEqual(alerts(10),[])
    assert.deepEqual(alerts(19),[])
    assert.deepEqual(alerts(35,raw.slice(0,2)),[])
    assert.deepEqual(alerts(35),['back-20'])
  }
})
test('shin comparison is side-only and independent of the absolute torso limit',()=>{
  const fs=series(()=>({trunk:35}))
  assert.ok(codes(analyze(fs)).includes('squat-lean'))
  for(const f of fs)f.points[27].inferred='support'
  assert.ok(!codes(analyze(fs)).includes('squat-lean'))
  for(const f of fs)f.values.trunk=51
  assert.ok(codes(analyze(fs)).includes('squat-lean'))
  assert.ok(!codes(analyze(fs,'squat','front')).includes('squat-lean'))
})
test('deadlift setup, straight knee and anatomically backward lockout (including mirrored clips)',()=>{
  const fs=series(t=>t<=.15?{knee:94}:t>=.45&&t<=.65?{knee:155,trunk:58}:{})
  for(const f of fs)if(Math.abs(f.t-1)<=.15)f.points[11].x=.43
  for(const mirrored of [false,true]){
    if(mirrored)for(const f of fs)for(const p of f.points)p.x=1-p.x
    const a=codes(analyze(fs,'deadlift'));for(const s of ['deadlift-setup','deadlift-lockout'])assert.ok(a.includes(s))
    assert.ok(!a.includes('deadlift-straight-knee'),'mid-pull extension is not a setup fault')
    assert.ok(codes(analyze(series(t=>t<=.2?{knee:155,trunk:58}:{}),'deadlift')).includes('deadlift-straight-knee'))
  }
  for(const f of fs)f.points[31].x=f.points[29].x
  assert.ok(!codes(analyze(fs,'deadlift')).includes('deadlift-lockout'))
})
test('clean catch must be marked; elbow must be directly observed; maximum is not one low frame',()=>{
  const fs=series(t=>({knee:t<.2?85:t>.85&&t<1.15?160:147,hip:t===.7?161:148,elbow:132}))
  const a=codes(analyze(fs,'powerClean'))
  for(const code of ['clean-elbow','clean-extension-knee','clean-catch-straight','powerClean-setup'])assert.ok(a.includes(code),code)
  assert.ok(!a.includes('clean-extension-hip'))
  for(const f of fs)f.points[15].inferred='temporal'
  const b=codes(analyze(fs,'powerClean','side',[],{...clean,manual:false,complete:false}))
  for(const code of ['clean-elbow','clean-catch-straight','powerClean-setup'])assert.ok(!b.includes(code))
  assert.deepEqual(analyze(fs,'powerClean','side',[],{...clean,extension:undefined}),[])
})
test('depth alone can trigger a high-clean setup or catch, but not a missed key instant',()=>{
  const fs=series(()=>({knee:130,depth:.03}))
  assert.ok(codes(analyze(fs,'powerClean')).includes('clean-catch-depth'))
  assert.ok(codes(analyze(fs,'powerClean')).includes('powerClean-setup'))
  const missing=fs.filter(f=>f.t<1||f.t>1.3)
  assert.ok(!codes(analyze(missing,'powerClean')).includes('clean-catch-depth'))
})
test('normalized bar drift is forward only, depends on measured radius and cannot span reacquisition',()=>{
  const fs=series(()=>({})),xs=[.5,.51,.55,.56,.57]
  const bars=xs.map((x,i)=>({x,t:i*.05,y:.8,r:.05,start:i===0}))
  for(const ex of ['deadlift','powerClean'] as const){
    const check=(bs:AlertBarPoint[])=>codes(analyze(fs,ex,'side',bs)).includes(`${ex}-bar`)
    assert.ok(check(bars))
    assert.ok(!check(bars.map(p=>({...p,x:1-p.x}))))
    assert.ok(!check(bars.map(p=>({...p,r:undefined}))))
    assert.ok(!check(bars.map((p,i)=>({...p,start:i===0||i===3}))))
    assert.ok(!check(bars.map(p=>({...p,confidence:.3}))))
  }
})
