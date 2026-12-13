import assert from 'node:assert/strict'
import test from 'node:test'
import {alertLanes,atFrame,contain,layout,sampleCount} from '../src/export-layout.ts'
import type {Frame} from '../src/engine.ts'
import type {MotionAlert} from '../src/alerts.ts'

test('both canvases contain the whole source without cropping or overlapping the report',()=>{
  for(const mode of ['portrait','landscape'] as const){
    const {width,height,stage,panel}=layout(mode)
    assert.deepEqual([width,height],mode==='portrait'?[720,1280]:[1280,720])
    assert.ok(stage.y+stage.h<=panel.y||stage.x+stage.w<=panel.x)
    for(const [w,h] of [[1080,1920],[1920,1080],[320,320]]){
      const r=contain(stage,w,h)
      assert.ok(Math.abs(r.w/r.h-w/h)<1e-10)
      assert.ok(r.x>=stage.x&&r.y>=stage.y&&r.x+r.w<=stage.x+stage.w+1e-9&&r.y+r.h<=stage.y+stage.h+1e-9)
    }
  }
})
test('CFR does not drop a partial last frame or stamp stale skeletons across tracking gaps',()=>{
  assert.equal(sampleCount(2),60);assert.equal(sampleCount(2.001),61);assert.throws(()=>sampleCount(NaN))
  const rows=[{t:.05},{t:.1},{t:1}] as Frame[]
  assert.equal(atFrame(rows,0),rows[0]);assert.equal(atFrame(rows,.095),rows[1]);assert.equal(atFrame(rows,.6),undefined)
})
test('overlapping or touching fault spans retain independent peaks and lanes',()=>{
  const items=[{start:.2,end:.4,peak:.3},{start:.1,end:.2,peak:.15},{start:.5,end:.8,peak:.7}] as MotionAlert[]
  const lanes=alertLanes(items)
  assert.equal(lanes.count,2);assert.deepEqual(lanes.items.map(x=>[x.a.peak,x.lane]),[[.15,0],[.3,1],[.7,0]])
})
