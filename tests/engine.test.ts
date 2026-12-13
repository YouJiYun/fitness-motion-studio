import test from 'node:test'
import assert from 'node:assert/strict'
import {measure,segment,summarize,defaults,report,chooseSide,upgradeSettings} from '../src/engine.ts'
import type {Frame,Sample} from '../src/engine.ts'
import {score} from '../src/quality.ts'
function sample():Sample{
  const points=Array.from({length:33},()=>({x:0,y:0,visibility:0}))
  ;[[11,100,30],[23,100,80],[25,100,120],[27,140,120]].forEach(([i,x,y])=>points[i]={x:x/320,y:y/180,visibility:.99})
  return {t:0,points,people:1}
}
test('非正方形视频按像素算内夹角，直膝为180°；视角门控',()=>{
  const s=sample();assert.equal(measure(s,320,180,'side',0).values.knee,90)
  s.points[27]={x:100/320,y:160/180,visibility:1};assert.equal(measure(s,320,180,'side',0).values.knee,180)
  assert.equal(measure(s,320,180,'front',0).values.knee,null)
  s.points[27].visibility=.2;assert.equal(measure(s,320,180,'side',0).values.knee,null)
  assert.notEqual(measure(s,320,180,'side',0).values.depth,null)
  assert.equal(chooseSide([s]),0)
})
function frames(vals:number[]):Frame[]{return vals.map((v,i)=>({...measure(sample(),320,180,'side',0),t:i*.11,values:{knee:180-v,hip:180-v,ankle:100-v/3,shoulder:null,elbow:null,trunk:12,depth:.03,width:null,offset:null}}))}
const vals=[0,0,10,35,65,90,90,89,90,88,60,35,12,2,0]
test('底部停顿和轻微抖动只计一次，时长来自证据时间',()=>{
  const f=frames([...vals,...vals]);const reps=segment(f,'squat','side')
  assert.equal(reps.length,2);assert.ok(reps.every(r=>r.complete))
  const result=summarize(f,reps[0],{...defaults,depth:.1})
  assert.equal(result.peaks.find(p=>p.key==='knee')?.value,90)
  assert.equal(result.peaks.find(p=>p.key==='depth')?.status,'偏离已选目标')
  assert.equal(result.down.value,reps[0].turn-reps[0].start)
  assert.notEqual(report('a','clip','date',defaults,f,reps,3,0).durationRange,null)
})
test('旧的接杠膝屈曲目标只换算一次',()=>{const s=upgradeSettings({...defaults,angleConvention:undefined,catchKnee:35});assert.equal(s.catchKnee,145);assert.equal(upgradeSettings(s).catchKnee,145)})
test('长遮挡或视频中断保留半次，不跨空档汇总',()=>{
  const f=frames(vals); f.slice(6,11).forEach(v=>v.values.knee=null)
  assert.ok(segment(f,'squat','side').every(r=>!r.complete))
  assert.equal(summarize(f,{start:0,turn:.6,end:1.5,complete:true,manual:true},defaults).peaks[0].value,null)
  assert.equal(segment(frames(vals.slice(0,8)),'squat','side')[0].complete,false)
})
test('硬拉身体先伸展后回落；正面需要手动边界',()=>{
  const f=frames(vals.map(v=>90-v));assert.equal(segment(f,'deadlift','side').filter(r=>r.complete).length,1)
  assert.deepEqual(segment(f,'deadlift','front'),[])
})
const cleanFrames=()=>frames([90,80,70,50,37,29,19,12,20,36,51,60,55,42,30,22,18]).map((f,i)=>({...f,t:i*.04}))
const cleanSettings={...defaults,exercise:'powerClean' as const}
test('评分不扣遮挡分；未确认或覆盖不足时拒评，时间证据取自人工观察点',()=>{
  const f=cleanFrames(),c=segment(f,'powerClean','side')[0],rep={...c,manual:true,complete:true}
  const settings={...cleanSettings,recoverTime:1,catchKnee:null}
  const make=(r:typeof rep,s:typeof settings|{catchKnee:number;recoverTime:number;exercise:'powerClean';view:'side'|'front';load:number|null;depth:number|null;down:number|null;up:number|null})=>report('a','clip','date',s,f,[r],1,0)
  const q=score(make(rep,settings));assert.equal(q.value,0);assert.equal(q.checks[0].t,rep.turn)
  assert.equal(score(make({...rep,manual:false},settings)).value,null)
  assert.equal(score(make(rep,{...settings,view:'front',catchKnee:40})).value,null)
})
test('高翻先伸展再屈膝并起立：候选不自动计次，不推断实际接杠',()=>{
  const f=cleanFrames(), candidates=segment(f,'powerClean','side')
  assert.equal(candidates.length,1);const c=candidates[0];assert.ok(c.start<c.extension!&&c.extension!<c.turn&&c.turn<c.end)
  assert.equal(c.complete,false);const summary=summarize(f,c,cleanSettings)
  assert.equal(summary.up,undefined);assert.equal(summary.catchAngles?.[0].value,null)
  assert.equal(segment(f.slice(0,10),'powerClean','side').length,0)
  assert.equal(segment(f.map((s,i)=>({...s,t:s.t+(i>8?.4:0)})),'powerClean','side').length,0)
  assert.equal(segment(f,'powerClean','front').length,0)
})
test('人工接杠时刻对应局部帧，不取全程峰值；逐指标拒测',()=>{
  const f=cleanFrames(),r={...segment(f,'powerClean','side')[0],turn:.401,manual:true,complete:true}
  const read=()=>summarize(f,r,cleanSettings).catchAngles!
  assert.equal(read()[0].t,.4);assert.equal(read()[0].value,129)
  f[10].values.hip=null;assert.equal(read()[0].value,null);assert.equal(read()[1].value,129)
  assert.ok(summarize(f,r,{...cleanSettings,view:'front'}).catchAngles!.every(p=>p.value===null))
  assert.ok(summarize(f.filter((_,i)=>i!==10&&i!==11),r,cleanSettings).catchAngles!.every(p=>p.value===null))
})
