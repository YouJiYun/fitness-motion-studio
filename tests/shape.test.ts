import test from 'node:test'
import assert from 'node:assert/strict'
import {extractBack,equivalentAngle} from '../src/spine.ts'
import {groundShoes} from '../src/stance.ts'
import {measure,type Sample} from '../src/engine.ts'
function model():Sample{const points=Array.from({length:33},()=>({x:0,y:0,visibility:0}));for(const [i,x,y] of [[11,.55,.2],[23,.55,.8],[25,.61,.84],[27,.50,.96],[29,.47,.98],[31,.57,.98]])points[i]={x,y,visibility:1};return {t:0,people:1,points}}
test('已知体表弓高与直线：掩码截面 + 像素轮廓保持同一几何定义',()=>{
 const f=measure(model(),300,300,'side',0)
 const angles=[0,.07].map(height=>{const w=300,h=300,data=new Uint8ClampedArray(w*h*4),mask=new Float32Array(w*h)
   for(let y=0;y<h;y++)for(let x=0;x<w;x++){const s=(240-y)/180,u=(s-.16)/.7,edge=165-180*(.22+height*Math.max(0,4*u*(1-u)));const inside=x>=edge&&x<195;mask[y*w+x]=+inside;data.fill(inside?230:30,(y*w+x)*4,(y*w+x)*4+3)}
   const r=extractBack({width:w,height:h,data},f,0,1,{width:w,height:h,data:mask});assert.ok(r);return equivalentAngle(r.ratio)})
 assert.ok(angles[0]<3);assert.ok(Math.abs(angles[1]-equivalentAngle(.07/.7))<6)
})
test('未来直立站位优于俯身时被杠片吸附的软脚点',()=>{
 const part=Array.from({length:32},(_,i)=>({...model(),t:i/10}));for(const s of part.slice(0,18)){s.points[23].x-=.25;s.points[11].x+=.14;for(const j of [27,29,31]){s.points[j].x-=.12;s.points[j].y-=.14;s.points[j].visibility=.3}}
 const raw=new Map(part.map(f=>[f.t,structuredClone(f)]))
 for(const f of part.slice(0,18))for(const j of [27,29,31])f.points[j].inferred='soft' as never
 groundShoes(part,500,500,0,raw)
 assert.equal(part[7].points[29].y,.98);assert.equal(part[7].points[31].x,.57);assert.equal(part[7].points[29].inferred,'support')
})
