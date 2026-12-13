import {visible,type Frame} from './engine.ts'
export type XY={x:number;y:number}
export type Back={t:number;interval?:number;edge:XY[];inner:XY[];depths:number[];ratio:number;lean:number;standing:boolean;confidence:number;method:'edge'|'mask'}
export type Raster={width:number;height:number;data:Uint8ClampedArray}
export const equivalentAngle=(ratio:number)=>4*Math.atan(2*Math.max(0,ratio))*180/Math.PI
export function extractBack(image:Raster,f:Frame,side:number,facing:number,mask?:{width:number;height:number;data:Float32Array}):Back|null{
 const {width:w,height:h,data}=image,H=f.points[23+side],S=f.points[11+side]
 if(f.people!==1||!visible(H)||!visible(S)||!facing||f.values.trunk==null)return null
 const dx=(S.x-H.x)*w,dy=(S.y-H.y)*h,L=Math.hypot(dx,dy);if(L<18)return null
 const nx=facing*dy/L,ny=-facing*dx/L
 const at=(s:number,d:number)=>({x:H.x*w+s*dx+d*L*nx,y:H.y*h+s*dy+d*L*ny})
 const rgb=(p:XY)=>4*(Math.round(p.y)*w+Math.round(p.x)),m=(p:XY)=>mask!.data[Math.floor(p.y*mask!.height/h)*mask!.width+Math.floor(p.x*mask!.width/w)]
 const count=9,steps=49,score:number[][]=[],from:number[][]=[],evidence:number[][]=[]
 for(let i=0;i<count;i++){const s=.16+.7*i/(count-1);score.push([]);from.push([]);evidence.push([])
   for(let j=0;j<steps;j++){const d=.06+j*.01,delta=Math.max(.018,1.3/L),a=at(s,d-delta),b=at(s,d+delta)
     if([a,b].some(p=>p.x<2||p.y<2||p.x>w-3||p.y>h-3)){score[i][j]=-Infinity;evidence[i][j]=0;from[i][j]=-1;continue}
     const ka=rgb(a),kb=rgb(b),contrast=Math.hypot(data[ka]-data[kb],data[ka+1]-data[kb+1],data[ka+2]-data[kb+2])/1.732
     const support=mask?Math.max(0,m(a)-m(b)):0
     const c=at(s,d),nearA=at(s,d-.55/L),nearB=at(s,d+.55/L),ka1=rgb(nearA),kb1=rgb(nearB)
     const sharp=Math.hypot(data[ka1]-data[kb1],data[ka1+1]-data[kb1+1],data[ka1+2]-data[kb1+2])/1.732
     const q=mask?Math.min(contrast,50)*.28+support*90+Math.min(sharp,100)*.3-10*Math.abs(m(c)-.5):Math.min(contrast,110)+.25*Math.min(sharp,100)
     evidence[i][j]=mask?support:contrast
     let prev=0,arg=-1
     if(i){prev=-Infinity;for(let k=Math.max(0,j-9);k<=Math.min(steps-1,j+9);k++){const v=score[i-1][k]-.22*(k-j)**2;if(v>prev){prev=v;arg=k}}}
     score[i][j]=q+prev;from[i][j]=arg
   }
 }
 const best=Math.max(...score[count-1]);if(!Number.isFinite(best))return null
 let j=score[count-1].indexOf(best);const ds:number[]=[],ev:number[]=[]
 for(let i=count-1;i>=0;i--){ds[i]=.06+j*.01;ev[i]=evidence[i][j];j=from[i][j]}
 if(ev.filter(v=>v>(mask?.18:24)).length<7||ds.filter(d=>d<=.07||d>=.53).length>2)return null
 const smooth=ds.map((d,i)=>i===0||i===count-1?d:(ds[i-1]+2*d+ds[i+1])/4)
 const boundary=smooth.map((d,i)=>at(.16+.7*i/(count-1),d)),A=boundary[0],B=boundary[count-1],len=Math.hypot(B.x-A.x,B.y-A.y)
 const sag=Math.max(0,...boundary.map((p,i)=>(p.x-A.x-(B.x-A.x)*i/(count-1))*nx+(p.y-A.y-(B.y-A.y)*i/(count-1))*ny))
 const norm=(p:XY)=>({x:p.x/w,y:p.y/h})
 return {t:f.t,interval:f.interval,edge:boundary.map(norm),inner:smooth.map((d,i)=>norm(at(.16+.7*i/(count-1),d*.78))),depths:smooth,ratio:sag/len,lean:f.values.trunk,standing:f.values.trunk<18&&(f.values.hip??0)>=155&&(f.values.knee??0)>=150&&f.floor!=null,confidence:ev.reduce((a,b)=>a+b)/count,method:mask?'mask':'edge'}
}
export function neutral(curves:Back[]){const eligible=curves.filter(c=>c.method==='mask'&&c.lean<18),standing=eligible.filter(c=>c.standing),a=(standing.length>=3?standing:eligible).map(c=>c.ratio).sort((a,b)=>a-b);return a.length>=3?a[Math.floor(a.length/2)]:null}
export function facingOf(f:Frame,side:number){const nose=f.points[0],ear=f.points[7+side],he=f.points[29+side],to=f.points[31+side]
 if(f.floor!=null&&visible(he)&&visible(to)&&Math.abs(to.x-he.x)>.02)return Math.sign(to.x-he.x)
 if(visible(nose)&&visible(ear)&&Math.abs(nose.x-ear.x)>.008)return Math.sign(nose.x-ear.x)
 return visible(he)&&visible(to)?Math.sign(to.x-he.x):0}
