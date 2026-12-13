import {visible,type Frame} from './engine.ts'
export type XY={x:number;y:number}
export type Back={t:number;interval?:number;breakBefore?:boolean;edge:XY[];inner:XY[];depths?:number[];ratio:number;lean:number;standing:boolean;confidence:number;method:'edge'|'mask'}
export type Raster={width:number;height:number;data:Uint8ClampedArray}
type Mask={width:number;height:number;data:Float32Array}
const count=9,start=.20,span=.64,min=.06,max=.36
export const backSection=(i:number)=>start+span*i/(count-1)
function valid(ds:number[]|undefined):ds is number[]{
 return !!ds&&ds.length===count&&Array.from(ds).every((d,i)=>Number.isFinite(d)&&d>=min&&d<=max&&
   (!i||Math.abs(d-ds[i-1])<=.036000001)&&(i<2||Math.abs(d-2*ds[i-1]+ds[i-2])<=.040000001))
}
// Perpendicular sagitta divided by the chord length, both in torso-length units.
function chord(ds:number[]){
 const slope=ds[count-1]-ds[0]
 return Math.max(0,...ds.map((d,i)=>d-ds[0]-slope*i/(count-1)))*span/(span*span+slope*slope)
}
export const equivalentAngle=(ratio:number)=>2*Math.atan(2*Math.max(0,ratio))*180/Math.PI
export function extractBack(image:Raster,f:Frame,side:number,facing:number,mask?:Mask):Back|null{
 const {width:w,height:h,data}=image,H=f.points[23+side],S=f.points[11+side]
 if(!mask||mask.width<1||mask.height<1||mask.data.length!==mask.width*mask.height||data.length!==w*h*4||
   f.people!==1||!visible(H)||!visible(S)||Math.abs(facing)!==1||f.values.trunk==null)return null
 const dx=(S.x-H.x)*w,dy=(S.y-H.y)*h,L=Math.hypot(dx,dy);if(L<18)return null
 const nx=facing*dy/L,ny=-facing*dx/L
 const at=(s:number,d:number)=>({x:H.x*w+s*dx+d*L*nx,y:H.y*h+s*dy+d*L*ny})
 const m=(p:XY)=>{
   if(p.x<0||p.x>=w||p.y<0||p.y>=h)return NaN
   const x=Math.max(0,p.x*mask.width/w-.5),y=Math.max(0,p.y*mask.height/h-.5)
   const i=Math.floor(x),j=Math.floor(y),k=Math.min(i+1,mask.width-1),l=Math.min(j+1,mask.height-1)
   const u=x-i,v=y-j
   return (1-v)*((1-u)*mask.data[j*mask.width+i]+u*mask.data[j*mask.width+k])+v*((1-u)*mask.data[l*mask.width+i]+u*mask.data[l*mask.width+k])
 }
 const rgb=(p:XY)=>4*(Math.floor(p.y)*w+Math.floor(p.x))
 const arms=[[11,13],[13,15],[12,14],[14,16]].flatMap(([a,b])=>{
   const A=f.points[a],B=f.points[b]
   return visible(A)&&visible(B)?[{a:{x:A.x*w,y:A.y*h},b:{x:B.x*w,y:B.y*h},upper:a===11||a===12}]:[]
 })
 const armAt=(p:XY)=>arms.some(({a,b,upper})=>{const x=b.x-a.x,y=b.y-a.y
   const u=Math.min(1,Math.max(0,((p.x-a.x)*x+(p.y-a.y)*y)/(x*x+y*y||1)))
   return !(upper&&u<.22)&&Math.hypot(p.x-a.x-u*x,p.y-a.y-u*y)<.06*L})
 const delta=Math.max(.024,2.5/L),farOff=Math.max(.055,5/L)
 const ds:number[]=[],scores:number[]=[]
 for(let i=0;i<count;i++){
   const s=backSection(i),probe=(d:number)=>m(at(s,d))
   let prev=probe(.02),d=NaN
   if(prev>=.55&&probe(.05)>=.55){
     for(let j=11;j<=Math.ceil(max/.002)+1;j++){
       const v=probe(j*.002)
       if(!Number.isFinite(v))break
       if(v<.5){d=.002*(j-1+(prev-.5)/(prev-v));break}
       prev=v
     }
   }
   if(d>=min&&d<=max){
     const a=at(s,Math.max(.02,d-delta)),b=at(s,d+farOff),inside=m(a),far=m(b),support=inside-far
     if(inside>=.55&&far<=.32&&support>=.26&&!armAt(at(s,d))){
       const ka=rgb(a),kb=rgb(b),contrast=Math.hypot(data[ka]-data[kb],data[ka+1]-data[kb+1],data[ka+2]-data[kb+2])
       scores.push(support*(.9+.1*Math.min(1,contrast/100)));ds.push(d);continue
     }
   }
   ds.push(NaN)
 }
 if(scores.length<count-2||!Number.isFinite(ds[0])||!Number.isFinite(ds[count-1]))return null
 for(let i=1;i<count-1;i++)if(!Number.isFinite(ds[i])){
   const left=i-1;let right=i+1
   while(!Number.isFinite(ds[right]))right++
   for(;i<right;i++)ds[i]=ds[left]+(ds[right]-ds[left])*(i-left)/(right-left)
 }
 // Fit inside the sampled soft boundary, then validate the profile. A fold
 // that needs more than 1.5 image pixels of correction is not edge jitter.
 const smooth=ds.map((d,i)=>i===0||i===count-1?d:(ds[i-1]+2*d+ds[i+1])/4)
 if(!valid(smooth)||smooth.some((d,i)=>Math.abs(d-ds[i])*L>1.5))return null
 ds.splice(0,ds.length,...smooth)
 const curve=(scale:number)=>ds.map((d,i)=>{const p=at(backSection(i),scale*d);return {x:p.x/w,y:p.y/h}})
 return {t:f.t,interval:f.interval,edge:curve(1),inner:curve(.78),depths:ds,ratio:chord(ds),lean:f.values.trunk,
   standing:f.values.trunk<18&&(f.values.hip??0)>=155&&(f.values.knee??0)>=150&&f.floor!=null,
   confidence:scores.reduce((a,b)=>a+b,0)/count,method:'mask'}
}
function measured(c:Back):c is Back&{depths:number[]}{return c.method==='mask'&&valid(c.depths)}
export function neutral(rows:Back[]):number[]|null{
 const poses=rows.filter(measured).filter(c=>c.standing&&c.lean<18)
 if(poses.length<3)return null
 return Array.from({length:count},(_,i)=>{const a=poses.map(c=>c.depths[i]).sort((a,b)=>a-b)
   return (a[(a.length-1)>>1]+a[a.length>>1])/2})
}
export function netRatio(row:Back,base:number[]):number{
 if(!measured(row)||!base||base.length!==count||!Array.from(base).every(d=>Number.isFinite(d)&&d>=min&&d<=max))return NaN
 // A standing indentation becoming flat is not a convex back. At each
 // section require *both* an outward silhouette and a baseline-relative rise.
 const net=row.depths.map((d,i)=>d-base[i]),ds=row.depths
 const height=(p:number[],i:number)=>{
   const slope=p[count-1]-p[0]
   return (p[i]-p[0]-slope*i/(count-1))*span/(span*span+slope*slope)
 }
 return Math.max(0,...ds.map((_,i)=>Math.min(height(ds,i),height(net,i))))
}
export function filterBackRows(rows:Back[]):Back[]{
 const result:Back[]=[],ordered=[...rows].sort((a,b)=>a.t-b.t)
 const linked=(a:Back,b:Back)=>!b.breakBefore&&a.interval===b.interval&&b.t>a.t&&b.t-a.t<=.4+1e-8
 const distance=(a:Back,b:Back)=>measured(a)&&measured(b)?Math.max(...a.depths.map((d,i)=>Math.abs(d-b.depths[i]))):Infinity
 let last=-2
 ordered.forEach((c,i)=>{
   if(!measured(c)||!Number.isFinite(c.t))return
   const p=ordered[i-1],n=ordered[i+1]
   const before=p&&linked(p,c)?distance(p,c):Infinity,after=n&&linked(c,n)?distance(c,n):Infinity
   if(Math.min(before,after)>.055)return
   // Neighbours agreeing with each other, not the middle frame, indicate a one-frame excursion.
   if(p&&n&&Number.isFinite(before)&&Number.isFinite(after)&&distance(p,n)<.025&&Math.min(before,after)>.032)return
   const discontinuity=result.length>0&&(i!==last+1||before>.055)
   result.push(discontinuity?{...c,breakBefore:true}:c);last=i
 })
 return result.map((c,i)=>{
   const p=result[i-1],n=result[i+1]
   if(!p||!n||c.breakBefore||n.breakBefore||!measured(p)||!measured(c)||!measured(n))return c
   const ds=c.depths.map((d,j)=>Math.max(Math.min(p.depths[j],n.depths[j]),Math.min(Math.max(p.depths[j],n.depths[j]),d)))
   if(!valid(ds)||!ds.some((d,j)=>d!==c.depths[j]))return c
   // Keep the measured frame's axis and pose; only move its sampled depths.
   const curve=(scale:number)=>c.edge.map((pt,j)=>{
     const q=c.inner[j],u=(scale*ds[j]/c.depths[j]-1)/.22
     return {x:pt.x+(pt.x-q.x)*u,y:pt.y+(pt.y-q.y)*u}
   })
   if(c.edge.length!==count||c.inner.length!==count)return c
   return {...c,depths:ds,ratio:chord(ds),edge:curve(1),inner:curve(.78)}
 })
}
export function facingOf(f:Frame,side:number){const nose=f.points[0],ear=f.points[7+side],he=f.points[29+side],to=f.points[31+side]
 if(f.floor!=null&&visible(he)&&visible(to)&&Math.abs(to.x-he.x)>.02)return Math.sign(to.x-he.x)
 if(visible(nose)&&visible(ear)&&Math.abs(nose.x-ear.x)>.008)return Math.sign(nose.x-ear.x)
 return visible(he)&&visible(to)?Math.sign(to.x-he.x):0}
