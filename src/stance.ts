import {visible,type Point,type Sample} from './engine.ts'
const median=(a:number[])=>{const s=a.slice().sort((x,y)=>x-y);return s.length?s[s.length>>1]:NaN}
export function groundShoes(part:Sample[],w:number,h:number,side:number,raw:Map<number,Sample>){
 const [sh,hi,kn,an,he,to]=[11,23,25,27,29,31].map(i=>i+side),ids=[an,he,to]
 const px=(p:Point,q:Point)=>Math.hypot((p.x-q.x)*w,(p.y-q.y)*h)
 const original=(f:Sample,j:number)=>{const s=raw.get(f.t),p=s?.points[j];if(!p)return;return {...p,visibility:p.visibility||(j>=27?s?.world?.[j]?.visibility:0)||0}}
 const usable=(p?:Point)=>p&&visible(p)&&(p.manual||p.visibility>=.62)&&!p.inferred
 const lengths=part.flatMap(f=>{const a=original(f,an),k=original(f,kn);return usable(a)&&usable(k)?[px(a!,k!)]:[]})
 const shin=median(lengths);if(!(shin>4))return
 const candidates=part.flatMap(f=>{const p=ids.map(j=>original(f,j));if(!p.every(usable)||f.detectedPeople!==undefined)return []
   const [a,b,c]=p as Point[],len=px(b,c);if(len<.25*shin||len>.85*shin||Math.abs(c.y-b.y)*h>.12*len||a.y>Math.max(c.y,b.y))return []
   const upright=visible(f.points[sh])&&visible(f.points[hi])&&Math.abs(f.points[sh].x-f.points[hi].x)*w<.4*(f.points[hi].y-f.points[sh].y)*h
   return [{t:f.t,p:[a,b,c],upright}]
 })
 const stable=candidates.flatMap(c=>{const pool=candidates.filter(q=>Math.abs(q.t-c.t)<.65&&q.p.every((p,j)=>px(p,c.p[j])<.17*shin))
   if(pool.length<3||pool.at(-1)!.t-pool[0].t<.08)return []
   return [{t:c.t,upright:pool.some(q=>q.upright),p:c.p.map((p,j)=>({...p,x:median(pool.map(q=>q.p[j].x)),y:median(pool.map(q=>q.p[j].y))}))}]
 });if(!stable.length)return
 for(const f of part){const p=f.points,k=p[kn];if(!visible(k)||ids.some(j=>p[j]?.manual))continue
   const anchorAge=(s:typeof stable[number])=>Math.abs(s.t-f.t)
   const before=stable.filter(s=>s.t<=f.t).at(-1),after=stable.find(s=>s.t>=f.t)
   const possible=[before,after].filter((s):s is typeof stable[number]=>!!s&&anchorAge(s)<=8).filter(s=>{const [a,b,c]=s.p,dx=Math.sign(c.x-b.x)*(k.x-a.x)*w/shin,d=px(k,a)/shin;return k.y<a.y&&d>=.72&&d<=1.24&&dx>=-.28&&dx<=.92})
   const best=possible.sort((a,b)=>(anchorAge(a)+(a.upright?0:1))-(anchorAge(b)+(b.upright?0:1)))[0]
   if(!best){
     const shapes=[before,after].filter((s):s is typeof stable[number]=>!!s&&anchorAge(s)<8).sort((a,b)=>anchorAge(a)-anchorAge(b))
     const sample=shapes[0];if(!sample||!visible(p[an])||!p[he]?.inferred&&!p[to]?.inferred)continue
     const [a,b,c]=sample.p,limit=Math.max(b.y,c.y)+.03*shin/h
     const translation=Math.min(p[an].y-a.y,limit-Math.max(b.y,c.y))
     // Don't stretch an ankle high above/below this reference shoe to meet the floor.
     if(Math.abs(p[an].y-a.y-translation)*h>.10*shin){for(const j of [he,to])if(p[j]?.inferred)p[j]={...p[j],inferred:undefined,visibility:0};continue}
     for(const [j,q] of [[he,b],[to,c]] as const)if(p[j]?.inferred)p[j]={x:p[an].x+q.x-a.x,y:q.y+translation,visibility:0,inferred:'ik'}
     f.floor=limit;continue
   }
   const direct=ids.map(j=>original(f,j))
   const [a,b,c]=best.p,sole=px(b,c)
   if(direct.every(usable)&&ids.every((j,i)=>px(direct[i]!,best.p[i])<=.12*shin)&&Math.abs(direct[1]!.y-direct[2]!.y)*h<.16*sole)continue
   if(direct.every(usable)&&Math.abs(direct[1]!.y-direct[2]!.y)*h<.22*sole&&Math.max(direct[1]!.y,direct[2]!.y)<Math.min(b.y,c.y)-.22*shin/h)continue
   const d=px(k,a),delta=Math.max(-.08*shin,Math.min(.08*shin,shin-d))
   p[an]={...a,x:a.x+(a.x-k.x)*delta/d,y:a.y+(a.y-k.y)*delta/d,inferred:'support',visibility:0}
   p[he]={...b,inferred:'support',visibility:0};p[to]={...c,inferred:'support',visibility:0}
   f.floor=Math.max(b.y,c.y)+.03*shin/h
 }
}
