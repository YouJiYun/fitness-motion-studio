import assert from 'node:assert/strict'
import test from 'node:test'
import {detectSideRings,sideTracker} from '../src/bar-track.ts'

const w=120,h=144
function raster(centres:number[][],hub=true,pan=0){
  const data=new Uint8Array(w*h)
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    data[y*w+x]=165+(((x-pan+120)%17)<7?23:0)+(y%19<4?12:0)
    for(const [cx,cy] of centres){
      const d=Math.hypot(x-cx,y-cy)
      if(d<18)data[y*w+x]=hub&&d<4?220:51
    }
  }
  return detectSideRings({width:w,height:h,data})
}
test('moving concentric plate is located in pixels; the stationary rack plate is not selected',()=>{
  const tr=sideTracker()
  for(let i=0;i<7;i++)tr.push(i/10,raster([[38,45+5*i],[89,91]]))
  assert.ok(tr.points.length>=4)
  for(const p of tr.points){
    assert.ok(Math.abs(p.x*w-38)<=2&&Math.abs(p.y*h-(45+50*p.t))<=2&&Math.abs(p.r!*w-18)<=2)
    assert.equal(p.source,'side-ring')
  }
  assert.equal(tr.points.filter(p=>p.start).length,1)
})
test('stationary, ambiguous, and camera-driven translation abstain',()=>{
  for(const kind of ['static','pan','ambiguous']){
    const tr=sideTracker()
    for(let i=0;i<6;i++)tr.push(i/10,raster(kind==='static'?[[54,63]]:kind==='pan'?[[47+4*i,64]]:[[32,49+i*5],[87,65+i*5]],true,kind==='pan'?i*4:0))
    assert.deepEqual(tr.points,[],kind)
  }
})
test('missing sleeve or missed observation cannot bridge a trail',()=>{
  const tr=sideTracker()
  for(let i=0;i<13;i++)tr.push(i/10,raster([[40,44+4*i]],i<5||i>7))
  assert.ok(tr.points.some(p=>p.t<.5))
  assert.ok(!tr.points.some(p=>p.t>=.5&&p.t<=.7))
  assert.equal(tr.points.find(p=>p.t>.7)?.start,true)
})
test('a moving wrist on a blank image never supplies an object centre',()=>{
  const tr=sideTracker(),data=new Uint8Array(w*h)
  for(let i=0;i<6;i++)tr.push(i/10,detectSideRings({width:w,height:h,data},{
    t:i/10,people:1,points:Array.from({length:33},()=>({x:.4,y:.3+i*.06,visibility:.99}))
  }))
  assert.deepEqual(tr.points,[])
})
