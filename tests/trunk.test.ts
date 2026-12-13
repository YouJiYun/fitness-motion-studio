import assert from 'node:assert/strict'
import test from 'node:test'
import {withTrunk,backAt} from '../src/trunk.ts'
import {measure,type Sample} from '../src/engine.ts'
import type {Back} from '../src/spine.ts'
const depths=[.10,.14,.18,.21,.23,.21,.18,.14,.10]
function torso(t:number,ratio:number):Back{return {t,interval:0,ratio,depths,standing:false,lean:45,confidence:1,method:'mask',edge:[],inner:[]}}
test('中立链起于髋、延至肩颈；体表偏移改变髋尾段读数而不改原始分段信号',()=>{
 const pts=Array.from({length:33},()=>({x:0,y:0,visibility:0}))
 for(const [j,x,y] of [[11,.4,.21],[23,.4,.45],[25,.6,.65],[27,.45,.82],[29,.41,.83],[31,.53,.83]])pts[j]={x,y,visibility:1}
 const s:Sample={t:0,points:pts,people:1},f=measure(s,640,480,'side',0)
 const neutral=withTrunk(f,640,480,0,null,null),curved=withTrunk(f,640,480,0,torso(0,.15),.02)
 assert.equal(neutral.spineNodes?.length,5);assert.deepEqual(neutral.spineNodes?.[0],{x:.4,y:.45});assert.equal(neutral.spineNodes?.at(-1)?.y,.21)
 assert.ok(Math.abs(neutral.values.hip!-f.values.hip!)<1e-8);assert.ok(Math.abs(curved.values.hip!-neutral.values.hip!)>4);assert.ok(curved.spineNodes![1].x<.4)
})
test('局部轮廓插值不跨长空白或主体区间',()=>{
 assert.equal(backAt([torso(0,.05),torso(.6,.15)],.3)?.ratio,.10)
 assert.equal(backAt([torso(0,.05),torso(1,.15)],.5),null)
 assert.equal(backAt([torso(0,.05),{...torso(.5,.15),interval:1}],.3),null)
})
