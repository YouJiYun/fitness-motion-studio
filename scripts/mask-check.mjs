// Input: local JSON with {samples,w,h}, from a consented, visible side-view squat.
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {chooseSide,measure,rejectSpikes} from '../src/engine.ts'
import {reconstruct} from '../src/occlusion.ts'
const {samples,w,h}=JSON.parse(await readFile(process.argv[2],'utf8')),side=chooseSide(samples)
for(const [start,len,mask] of [[1.8,1.5,[27,29,31]],[3.1,2.7,[27,29,31]],[2.5,.4,[25,27,29,31]]]){
  const removed=samples.map(s=>s.t<start||s.t>start+len?s:{...s,
    points:s.points.map((p,j)=>mask.includes(j-side)?{x:.5,y:.5,visibility:0}:p),
    world:s.world?.map((p,j)=>mask.includes(j-side)?{x:0,y:0,z:0,visibility:0}:p)})
  const restored=reconstruct(rejectSpikes(removed),w,h,side,'squat')
  const result={}
  for(const key of ['knee','ankle']){
    const errors=[],truth=[],pred=[];let eligible=0
    for(let i=0;i<samples.length;i++){
      if(samples[i].t<start||samples[i].t>start+len)continue
      const target=measure(samples[i],w,h,'side',side).values[key],f=measure(restored[i],w,h,'side',side)
      if(target===null)continue;eligible++
      if(f.values[key]===null)continue;assert.ok(f.estimated[key])
      pred.push(f.values[key]);truth.push(target);errors.push(Math.abs(f.values[key]-target))
    }
    assert.ok(errors.length>0,`${key}: no recovered values`)
    const avg=a=>a.reduce((s,v)=>s+v,0)/a.length
    result[key]={eligible,returned:errors.length,MAE:+avg(errors).toFixed(2),RMSE:+Math.sqrt(avg(errors.map(e=>e*e))).toFixed(2),outsideObservedRangeDeg:+Math.max(0,Math.max(...pred)-Math.max(...truth),Math.min(...truth)-Math.min(...pred)).toFixed(2)}
  }
  console.log(JSON.stringify({start,len,result}))
}
