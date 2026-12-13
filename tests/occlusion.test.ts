import test from 'node:test'
import assert from 'node:assert/strict'
import {reconstruct} from '../src/occlusion.ts'
import {measure,type Sample} from '../src/engine.ts'
import {playbackFrame} from '../src/playback.ts'
const trajectory=():Sample[]=>Array.from({length:121},(_,i)=>{
  const pts=Array.from({length:33},()=>({x:.5,y:.5,visibility:0}))
  for(const [j,x,y] of [[11,.34,.18],[23,.36,.4],[25,.49,.59],[27,.39,.82],[29,.34,.86],[31,.48,.86]])pts[j]={x,y,visibility:.99}
  return {t:i/30,points:pts,people:1}
})
test('稳定闭链锚点恢复两秒足踝缺口；保留原始序列和人工锚点',()=>{
 const f=trajectory();for(const s of f.slice(20,80))for(const j of [27,29,31])s.points[j]={x:.5,y:.5,visibility:0}
 f[42].points[29]={x:.33,y:.86,visibility:1,manual:true}
 const copy=structuredClone(f),out=reconstruct(f,500,500,0,'squat')
 assert.deepEqual(f,copy);assert.deepEqual(out[42].points[29],f[42].points[29])
 const a=measure(out[40],500,500,'side',0);assert.ok(a.estimated?.knee&&a.estimated.ankle)
 assert.ok(Math.abs(a.values.ankle!-measure(f[1],500,500,'side',0).values.ankle!)<1)
})
test('已锁定的主角遇到背景人仍可复盘；长时间无法确认主角不可跨越',()=>{
 const f=trajectory();f[10].people=2;f[20].people=0;f[20].points=[]
 for(const s of f.slice(35,110)){s.people=0;s.points=[]}
 const out=reconstruct(f,500,500,0,'deadlift')
 assert.equal(out[10].detectedPeople,2);assert.equal(out[10].people,1);assert.equal(out[20].detectedPeople,0);assert.ok(out[20].points[25].inferred)
 assert.equal(measure(out[60],500,500,'side',0).values.knee,null)
})
test('锁定挡髋和超过六秒稳定足锚，包括片头片尾可做估计',()=>{
 const f=Array.from({length:301},(_,i)=>({...trajectory()[0],t:i/30}))
 for(let i=0;i<f.length;i++){if(i!==10&&i!==275)for(const j of [27,29,31])f[i].points[j].visibility=.2;if(i>80&&i<200)f[i].points[23].visibility=.1}
 const out=reconstruct(f,500,500,0,'powerClean')
 for(const i of [0,90,120,190,300]){const v=measure(out[i],500,500,'side',0);assert.notEqual(v.values.knee,null);assert.notEqual(v.values.ankle,null);assert.ok(v.estimated?.ankle)}
})
test('同一主角稀疏采样之间 60Hz 插值，人工修正仍以真实帧为准',()=>{
 const raw=trajectory().slice(0,5).map((s,i)=>({...s,t:i*.21}))
 const frames=reconstruct(raw,500,500,0,'squat').map(s=>measure(s,500,500,'side',0))
 for(let i=0;i<50;i++){const f=playbackFrame(frames,i/60,500,500,'side',0,true);assert.ok(f&&f.values.knee!==null)}
 assert.equal(playbackFrame(frames,.211,500,500,'side',0,true),frames[1]);assert.equal(playbackFrame(frames,.105,500,500,'side',0,false),undefined)
})
