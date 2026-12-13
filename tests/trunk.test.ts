import assert from 'node:assert/strict'
import test from 'node:test'
import {withTrunk,backAt,spineControl} from '../src/trunk.ts'
import {measure} from '../src/engine.ts'
import {backSection,equivalentAngle,netRatio,type Back} from '../src/spine.ts'

const depths=[.14,.166,.192,.218,.233,.218,.192,.166,.14],base=depths.map(()=>.10)
function torso(t:number,ratio:number,ds=depths):Back{
 const edge=ds.map((x,i)=>({x,y:backSection(i)}))
 return {t,interval:0,ratio,depths:ds,standing:false,lean:45,confidence:1,method:'mask',edge,inner:edge}
}
function pose(){
 const points=Array.from({length:33},()=>({x:0,y:0,visibility:0}))
 for(const [j,x,y] of [[7,.65,.09],[11,.54,.21],[23,.4,.45],[25,.6,.65],[27,.45,.82],[29,.41,.83],[31,.53,.83]])points[j]={x,y,visibility:1}
 return measure({t:0,points,people:1},640,480,'side',0)
}
test('弓形准确连接髋肩，整段偏移不越过总长与局部背深上限，显示角未被视觉上限截断',()=>{
 const f=pose()
 for(const ds of [depths,[.06,.085,.11,.135,.150,.135,.11,.085,.06]]){
   const row=torso(0,.35,ds),g=withTrunk(f,640,480,0,row,base),ns=g.spineNodes!,c=spineControl(ns)
   assert.equal(g.backAngle,equivalentAngle(netRatio(row,base)));assert.ok(g.backAngle!>15)
   assert.deepEqual(ns[0],{x:.4,y:.45});assert.deepEqual(ns[4],{x:.54,y:.21});assert.ok(ns[1].x<.435)
   assert.notEqual(f.values.hip,g.values.hip)
   for(let i=0;i<=200;i++){
     const s=i/200,x=(1-s)**2*ns[0].x+2*s*(1-s)*c.x+s*s*ns[4].x
     const y=(1-s)**2*ns[0].y+2*s*(1-s)*c.y+s*s*ns[4].y,dx=.14*640,dy=-.24*480
     const off=((x-.4)*640*dy-(y-.45)*480*dx)/(dx*dx+dy*dy),j=Math.max(0,Math.min(7,ds.findLastIndex((_,k)=>backSection(k)<=s)))
     const u=Math.max(0,Math.min(1,(s-backSection(j))/(backSection(j+1)-backSection(j))))
     assert.ok(off>=-1e-10&&off<=Math.min(.09,.6*(ds[j]+u*(ds[j+1]-ds[j])))+1e-10)
   }
 }
})
test('原始站立姿势、缺轮廓、缺基线和不可信截面都只绘制中立链',()=>{
 const f=pose(),row=torso(0,.4)
 const standing={...f,values:{...f.values,trunk:17.99,hip:160}}
 const cases=[withTrunk(standing,640,480,0,row,base),withTrunk({...standing,values:{...standing.values,hip:140}},640,480,0,row,base),withTrunk(f,640,480,0,null,base),withTrunk(f,640,480,0,row,null),
   withTrunk(f,640,480,0,{...row,method:'edge'},base),withTrunk(f,640,480,0,{...row,edge:[]},base),withTrunk(f,640,480,0,row,[NaN])]
 for(const g of cases){
   assert.deepEqual(g.spineOffsets,[0,0,0,0,0]);assert.equal(g.backAngle,undefined);assert.equal(g.spineCalibrated,false)
 }
 assert.equal(cases[0].values.hip,160)
})
test('局部轮廓插值不跨长空白、断点或主体区间',()=>{
 assert.equal(backAt([torso(0,.05),torso(.6,.15)],.3)?.ratio,.10)
 assert.equal(backAt([torso(0,.05),torso(1,.15)],.5),null)
 assert.equal(backAt([torso(0,.05),{...torso(.5,.15),interval:1}],.3),null)
 assert.equal(backAt([torso(0,.05),{...torso(.5,.15),breakBefore:true}],.3),null)
})
