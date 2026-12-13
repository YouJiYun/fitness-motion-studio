import test from 'node:test'
import assert from 'node:assert/strict'
import {extractBack,equivalentAngle,neutral,netRatio,filterBackRows,type Back} from '../src/spine.ts'
import {groundShoes} from '../src/stance.ts'
import {buildAlerts} from '../src/alerts.ts'
import {measure,type Sample} from '../src/engine.ts'
function model():Sample{const points=Array.from({length:33},()=>({x:0,y:0,visibility:0}));for(const [i,x,y] of [[11,.55,.2],[23,.55,.8],[25,.61,.84],[27,.50,.96],[29,.47,.98],[31,.57,.98]])points[i]={x,y,visibility:1};return {t:0,people:1,points}}
function scene(depth:(s:number)=>number,lean=0,alter?:(s:number,d:number,inside:boolean)=>number,length=180){
 const w=400,h=400,sample=model(),dx=length*Math.sin(lean),dy=-length*Math.cos(lean)
 sample.points[23]={x:.45,y:.78,visibility:1};sample.points[11]={x:.45+dx/w,y:.78+dy/h,visibility:1}
 sample.points[25]={x:.45,y:.87,visibility:1};sample.points[27]={x:.45,y:.96,visibility:1};sample.floor=.98
 const f=measure(sample,w,h,'side',0),data=new Uint8ClampedArray(w*h*4),mask=new Float32Array(w*h)
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   const X=x+.5-.45*w,Y=y+.5-.78*h,s=(X*dx+Y*dy)/length**2,d=(X*dy-Y*dx)/length**2
   const inside=d>=-.1&&d<=depth(s);mask[y*w+x]=alter?alter(s,d,inside):+inside
   // A high-contrast background stripe is stronger than the actual silhouette.
   const k=4*(y*w+x);data.fill(d>.23&&d<.27?255:inside?45:44,k,k+3)
 }
 const image={width:w,height:h,data},seg={width:w,height:h,data:mask}
 return {read:()=>extractBack(image,f,0,1,seg),image,f}
}
const dome=(s:number)=>Math.max(0,1-((s-.52)/.32)**2)
test('高对比背景不能替代 mask，孤立杠片、外侧再入和手臂不作为背缘',()=>{
 const good=scene(()=>.16),r=good.read();assert.ok(r&&r.ratio<.01);assert.ok(r.depths?.every(d=>Math.abs(d-.16)<.005))
 assert.equal(extractBack(good.image,good.f,0,1),null)
 assert.equal(scene(()=>.16,0,(_,d)=>+(d>.17&&d<.24)).read(),null)
 const island=scene(()=>.16,0,(s,d,v)=>+(v||(s>.45&&s<.57&&d>.188&&d<.23))).read()
 assert.ok(island&&island.depths!.every(d=>Math.abs(d-.16)<.005))
 assert.ok(scene(()=>.16,0,(_,d,v)=>+(v||(d>.225&&d<.25))).read())
 assert.equal(scene(()=>.16,0,(_,d,v)=>d<.055?.52:+v).read(),null)
 good.f.points[13]={x:.45-.16*180/400,y:.78-.52*180/400,visibility:1}
 assert.equal(good.read(),null)
})
test('最多修补两个内部截面，缺失端点、第三个缺口、邻深跳变或异常折角均拒测',()=>{
 const stripe=(s:number,c:number)=>Math.abs(s-c)<.018
 const hole=(s:number,d:number,inside:boolean)=>stripe(s,.52)?0:+inside
 assert.ok(scene(()=>.16,0,hole).read())
 assert.equal(scene(()=>.16,0,(s,_d,v)=>stripe(s,.2)?0:+v).read(),null)
 const two=scene(s=>.13+s*.11,0,(s,d,v)=>stripe(s,.6)?0:hole(s,d,v)).read()
 assert.ok(two);for(const i of [4,5])assert.ok(Math.abs(two.depths![i]-(.13+(.20+.08*i)*.11))<.007)
 assert.equal(scene(()=>.16,0,(s,d,v)=>stripe(s,.6)||stripe(s,.68)?0:hole(s,d,v)).read(),null)
 assert.equal(scene(s=>.16+(s>.56?.05:0)).read(),null)
 assert.equal(scene(s=>.16+(stripe(s,.52)?.028:0)).read(),null)
})
test('像素尺度探针能识别低分辨率的宽背软边界，但不跨空气去取远方前景',()=>{
 const L=50,edge=.32
 const soft=scene(()=>edge,.66,(_,d)=>Math.max(0,Math.min(1,.5+(edge-d)*L/6)),L).read()
 assert.ok(soft);assert.ok(soft.depths!.every(d=>Math.abs(d-edge)<.008))
 assert.equal(scene(()=>.4,.66,undefined,L).read(),null)
})
test('直立逐截面中位数消除固有轮廓，俯身弓背用净弦高计算两线角',()=>{
 const shape=(s:number)=>.14+.015*dome(s)
 const upright=scene(shape).read()!,standing={...upright,standing:true,lean:0}
 const rows=[standing,{...standing,t:.2},{...standing,t:.4,depths:standing.depths!.map(d=>d+.008)}]
 const base=neutral(rows);assert.deepEqual(base,standing.depths);assert.ok(base)
 assert.equal(netRatio(standing,base),0)
 assert.equal(neutral(rows.map(r=>({...r,standing:false}))),null)
 assert.equal(neutral(rows.map(r=>({...r,depths:undefined}))),null)
 assert.ok(Number.isNaN(netRatio({...standing,depths:undefined},base)))
 const bent=scene(s=>shape(s)+.038*dome(s),.88).read();assert.ok(bent)
 assert.ok(Math.abs(netRatio(bent,base)-.038/.64)<.013)
 assert.ok(Math.abs(equivalentAngle(.1)-22.619865)<.00001)
})
test('逐截面扣除基线后才取最大弓高，不能先减标量峰值',()=>{
 const profile=(peak:number)=>Array.from({length:9},(_,i)=>.15+.03*Math.exp(-((i-peak)**2)/3))
 const r=scene(()=>.15).read()!,base=profile(2),shifted={...r,depths:profile(6)}
 assert.ok(netRatio(shifted,base)>.035)
})
test('站姿内凹在屈髋时变平不等于向外弓起',()=>{
 const flat=scene(()=>.25,.84).read()!,rest=Array.from({length:9},(_,i)=>.25-.055*dome(.20+.08*i))
 const ratio=netRatio(flat,rest)
 assert.ok(ratio<=flat.ratio+1e-8)
 assert.ok(equivalentAngle(ratio)<2)
})
for(const [rise,code] of [[.049,'back-15'],[.067,'back-20']] as const)test(`受控合成屈髋掩码：独立模板和三帧实测背缘触发 ${code}`,()=>{
 const shots=[0,1,2,3,4,5].map(i=>{
   const bent=i>=3
   const shot=scene(s=>.15+(i%3-1)*.001+(bent?rise:0)*dome(s),bent?.84+.012*(i-3):0)
   shot.f.t=i*.18
   return shot
 })
 const rows=filterBackRows(shots.map(shot=>{const r=shot.read();assert.ok(r);return r}))
 assert.equal(rows.length,6);assert.deepEqual(rows.map(r=>r.standing),[true,true,true,false,false,false])
 const base=neutral(rows);assert.ok(base)
 const curves=rows.map(r=>({t:r.t,angle:equivalentAngle(netRatio(r,base)),breakBefore:r.breakBefore}))
 const alerts=buildAlerts(shots.map(s=>s.f),[],'deadlift','side',0,400,400,[],curves)
 const alert=alerts.find(a=>a.code===code);assert.ok(alert)
 assert.equal(alert.samples,3);assert.equal(alert.start,shots[3].f.t);assert.equal(alert.end,shots[5].f.t)
 assert.equal(alert.value,Math.max(...curves.slice(3).map(c=>c.angle)))
})
test('时序过滤拒绝单帧尖刺、不跨越时间或镜头断点借证据',()=>{
 const seed=scene(()=>.16).read()!,row=(t:number,d=.16,interval=0):Back=>({...seed,t,interval,depths:Array(9).fill(d)})
 const input=[row(0),row(.16,.163),row(.32,.204),row(.48),row(.64),row(1.5),row(1.66,.162,1),row(1.82,.16,1),row(2,.16,2)]
 const out=filterBackRows(input)
 assert.deepEqual(out.map(c=>c.t),[0,.16,.48,.64,1.66,1.82])
 assert.deepEqual(out.filter(c=>c.breakBefore).map(c=>c.t),[.48,1.66])
 assert.deepEqual(filterBackRows([row(0),row(.16,.164),row(.32)]).map(c=>c.depths![4]),[.16,.16,.16])
 assert.equal(filterBackRows([row(0),row(.16,.20),row(.32,.24),row(.48,.28)]).length,4)
})
test('未来直立站位优于俯身时被杠片吸附的软脚点',()=>{
 const part=Array.from({length:32},(_,i)=>({...model(),t:i/10}));for(const s of part.slice(0,18)){s.points[23].x-=.25;s.points[11].x+=.14;for(const j of [27,29,31]){s.points[j].x-=.12;s.points[j].y-=.14;s.points[j].visibility=.3}}
 const raw=new Map(part.map(f=>[f.t,structuredClone(f)]))
 for(const f of part.slice(0,18))for(const j of [27,29,31])f.points[j].inferred='soft' as never
 groundShoes(part,500,500,0,raw)
 assert.equal(part[7].points[29].y,.98);assert.equal(part[7].points[31].x,.57);assert.equal(part[7].points[29].inferred,'support')
})
