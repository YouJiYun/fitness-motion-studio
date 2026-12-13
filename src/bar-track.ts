import type {Sample} from './engine'

export type BarPoint={t:number;x:number;y:number;r:number|null;start:boolean;source:'side-ring'|'side-template'|'manual'|'auto-bar'}
export type SideImage={width:number;height:number;data:ArrayLike<number>}
type Circle={x:number;y:number;r:number;hub:number;score:number}
type Observation={w:number;h:number;gray:Uint8Array;circles:Circle[]}
const rays=Array.from({length:24},(_,i)=>[Math.cos(i*Math.PI/12),Math.sin(i*Math.PI/12)])
const table=new Map<number,Int32Array[]>()
function ringOffsets(w:number){
  if(!table.has(w)){
    const offsets=Array.from({length:Math.ceil(.36*w)+4},(_,r)=>Int32Array.from(rays,([x,y])=>Math.round(x*r)+w*Math.round(y*r)))
    if(table.size>=4)table.clear()
    table.set(w,offsets)
  }
  return table.get(w)!
}
// Score signed inside/outside contrast distributed around the circumference;
// a bright line across the centre or an unbroken uniform disc is insufficient.
function ring(gray:Uint8Array,k:number,inside:Int32Array,outside:Int32Array,stride:number,rim?:Int32Array,tangent?:Int32Array){
  let pos=0,neg=0,sum=0,quadrants=0,opposite=0,aligned=0
  for(let i=0;i<24;i+=stride){
    const d=gray[k+inside[i]]-gray[k+outside[i]]
    if(rim&&tangent){
      const e=k+rim[i],j=tangent[(i+6)%24]
      if(Math.abs(d)>=12&&Math.abs(d)>1.15*Math.abs(gray[e+j]-gray[e-j]))aligned++
    }
    if(d>=9){pos++;quadrants|=1<<(i/6|0)}else if(d<=-9){neg++;opposite|=1<<(i/6|0)}
    sum+=Math.min(52,Math.abs(d))
  }
  const n=24/stride,major=Math.max(pos,neg)
  if((rim&&aligned<15)||(pos>=neg?quadrants:opposite)!==15||major/n<.54||(pos+neg)/n<.70)return 0
  return sum/n*(.45+.55*major/n)
}
export function detectSideRings(image:SideImage,pose?:Sample):Observation{
  const {width:w,height:h,data}=image,n=w*h,gray=new Uint8Array(n),circles:Circle[]=[]
  const out={w,h,gray,circles}
  if(data.length===n)gray.set(data)
  else if(data.length===4*n){for(let i=0;i<n;i++)gray[i]=(77*data[4*i]+150*data[4*i+1]+29*data[4*i+2])>>8}
  else throw Error('像素尺寸不符')
  if(pose&&(pose.people!==1||(pose.detectedPeople??1)>1))return out
  const hands=pose?[15,16].map(i=>pose.points[i]).filter(p=>p&&p.visibility>=.5&&p.x>=0&&p.x<=1&&p.y>=0&&p.y<=1):[]
  const offsets=ringOffsets(w),lo=Math.max(7,Math.round(w*.038)),hi=Math.floor(Math.min(w*.35,h*.45)),hubs:Circle[]=[]
  // Coloured bumper plates can have a low-contrast metal sleeve. Locate the
  // enclosure first, then independently check its rim and the hub inside it.
  if(data.length===4*n){
    const hue=new Uint8Array(n),queue=new Int32Array(n)
    for(let i=0;i<n;i++){const r=data[4*i],g=data[4*i+1],b=data[4*i+2],m=Math.max(r,g,b),d=m-Math.min(r,g,b);if(d>=22&&d>m*.27&&m>48)hue[i]=1+Math.floor(((m===r?(g-b)/d:m===g?2+(b-r)/d:4+(r-g)/d)+6.5)%6)}
    for(let i=0;i<n;i++){const label=hue[i];if(!label)continue;let head=0,end=1,x0=w,x1=0,y0=h,y1=0;queue[0]=i;hue[i]=0
      while(head<end){const k=queue[head++],x=k%w,y=Math.floor(k/w);x0=Math.min(x,x0);x1=Math.max(x,x1);y0=Math.min(y,y0);y1=Math.max(y,y1)
        for(const j of [x?k-1:-1,x<w-1?k+1:-1,k-w,k+w])if(hue[j]===label){queue[end++]=j;hue[j]=0}}
      const ww=x1-x0+1,hh=y1-y0+1,r=Math.round((ww+hh)/4),cx=(x0+x1)>>1,cy=(y0+y1)>>1
      if(r<lo||r>hi||Math.min(ww,hh)/Math.max(ww,hh)<.76||end<.47*ww*hh||end>.92*ww*hh||Math.min(cx,w-1-cx,cy,h-1-cy)<r+4)continue
      if(hands.length&&!hands.some(p=>Math.abs(p.x*w-cx)<w*.36&&Math.abs(p.y*h-cy)<w*.24))continue
      let candidate:Circle|undefined
      for(let x=cx-1;x<=cx+1;x++)for(let y=cy-1;y<=cy+1;y++){const k=y*w+x,rim=ring(gray,k,offsets[r-2],offsets[r+2],2)
        if(rim<12)continue
        for(let hub=2;hub<=Math.max(2,Math.round(r*.25));hub++){
          const sleeve=ring(gray,k,offsets[hub-1],offsets[hub+1],2),score=Math.sqrt(rim*sleeve)
          if(sleeve>10&&(!candidate||score>candidate.score))candidate={x,y,r,hub,score}
        }
      }if(candidate)circles.push(candidate)
    }
  }
  for(let y=lo+2;y<h-lo-2;y+=2)for(let x=lo+2;x<w-lo-2;x+=2){
    if(hands.length&&!hands.some(p=>Math.abs(p.x*w-x)<w*.36&&Math.abs(p.y*h-y)<w*.24))continue
    const edge=Math.min(x,w-1-x,y,h-1-y),k=y*w+x
    let score=0,hub=0
    for(let r=2;r<=Math.min(edge-2,Math.max(4,Math.round(w*.048)));r++){
      const wide=ring(gray,k,offsets[r-2],offsets[r+2],3)
      const s=wide&&wide*.7+ring(gray,k,offsets[r-1],offsets[r+1],3)*.3
      if(s>score){score=s;hub=r}
    }
    if(score>=17)hubs.push({x,y,r:0,hub,score})
  }
  hubs.sort((a,b)=>b.score-a.score)
  const checked:Circle[]=[]
  for(const p of hubs){
    if(checked.some(q=>Math.abs(p.x-q.x)<=3&&Math.abs(p.y-q.y)<=3))continue
    checked.push(p)
    if(checked.length>240)break
    let {x,y,hub}=p,centreScore=0
    for(let cy=p.y-1;cy<=p.y+1;cy++)for(let cx=p.x-1;cx<=p.x+1;cx++)for(let rh=Math.max(2,p.hub-2);rh<=p.hub+2;rh++){
      const s=ring(gray,cy*w+cx,offsets[rh-1],offsets[rh+1],1)
      if(s>centreScore){x=cx;y=cy;hub=rh;centreScore=s}
    }
    if(centreScore<14)continue
    const edge=Math.min(x,w-1-x,y,h-1-y)-2,k=y*w+x
    let best=0,radius=0
    for(let r=Math.max(lo,hub*3);r<=Math.min(edge,hi,hub*16);r++){
      const s=ring(gray,k,offsets[r-2],offsets[r+2],1,offsets[r],offsets[2])
      if(s>best){best=s;radius=r}
    }
    if(best>=15)circles.push({x,y,hub,r:radius,score:Math.sqrt(best*centreScore)})
  }
  circles.sort((a,b)=>b.score-a.score)
  out.circles=circles.filter((p,i)=>!circles.slice(0,i).some(q=>Math.hypot(q.x-p.x,q.y-p.y)<Math.max(5,.45*Math.min(p.r,q.r)))).slice(0,20)
  return out
}
function compatible(a:Circle,b:Circle){
  return Math.abs(a.r-b.r)<=Math.max(2,.16*a.r)&&Math.abs(a.hub-b.hub)<=Math.max(2,.45*a.hub)&&Math.hypot(a.x-b.x,a.y-b.y)<=a.r*1.6
}
// Translation must explain the pixels better than leaving the object still.
// Check the background separately so movement caused by panning is not evidence.
function moving(a:Observation,p:Circle,b:Observation,q:Circle){
  const dx=q.x-p.x,dy=q.y-p.y
  if(Math.hypot(dx,dy)<Math.max(2.9,p.r*.09))return false
  const {w,h}=a
  let still=0,shift=0,n=0
  for(const rr of [p.hub-1,p.hub+1,.65*p.r,p.r-2,p.r+1])for(const [ux,uy] of rays){
    const x=p.x+Math.round(ux*rr),y=p.y+Math.round(uy*rr)
    if(x+dx<0||x+dx>=w||y+dy<0||y+dy>=h)continue
    const i=y*w+x,g=a.gray[i]
    still+=Math.abs(g-b.gray[i]);shift+=Math.abs(g-b.gray[i+dy*w+dx]);n++
  }
  if(!n||still-shift<n*2||shift>still*.84||shift>n*48)return false
  let base=0,aligned=0,count=0
  for(let y=4;y<h-4;y+=8)for(let x=4;x<w-4;x+=8){
    if(x+dx<0||x+dx>=w||y+dy<0||y+dy>=h||Math.hypot(x-p.x,y-p.y)<1.6*p.r)continue
    const i=y*w+x;base+=Math.min(45,Math.abs(a.gray[i]-b.gray[i]))
    aligned+=Math.min(45,Math.abs(a.gray[i]-b.gray[i+w*dy+dx]));count++
  }
  return !(base>count*2&&aligned<base*.78)
}
type Evidence={t:number;w:number;h:number;circle?:Circle;prior?:Circle;conflict?:boolean}
type Row={image:Observation;e:Evidence}
export function sideTracker(){
  let rows:Row[]=[]
  const evidence:Evidence[]=[]
  const history:Observation[]=[]
  function offer(e:Evidence,p:Circle,prior?:Circle){
    if((e.circle&&e.circle!==p)||(prior&&e.prior&&e.prior!==prior))e.conflict=true
    e.circle=p
    if(prior)e.prior=prior
  }
  function push(t:number,image:Observation){
    history.push(image)
    const prev=rows.at(-1)
    if(prev&&(t<=prev.e.t||t-prev.e.t>.18||image.w!==prev.image.w||image.h!==prev.image.h))rows=[]
    const e={t,w:image.w,h:image.h};evidence.push(e);rows.push({e,image})
    if(rows.length<3)return
    const [a,b,c]=rows;rows.shift()
    const valid:{q:Circle;p:Circle;r:Circle;left:boolean;right:boolean}[]=[]
    for(const p of b.image.circles){
      for(const q of a.image.circles.filter(q=>compatible(p,q)))for(const r of c.image.circles.filter(r=>compatible(p,r))){
        if(Math.hypot(q.x+r.x-2*p.x,q.y+r.y-2*p.y)>Math.max(5,.55*p.r))continue
        if(!moving(a.image,q,c.image,r))continue
        const left=moving(a.image,q,b.image,p),right=moving(b.image,p,c.image,r)
        if(left||right)valid.push({q,p,r,left,right})
        if(valid.length>1){b.e.conflict=true;return}
      }
    }
    if(!valid.length)return
    const {p,q,r,left,right}=valid[0]
    if(left)offer(a.e,q)
    offer(b.e,p,left?q:undefined)
    if(right)offer(c.e,r,p)
  }
  function collect(){
    const extended=new Map<number,Circle>()
    for(let i=0;i<evidence.length;i++){const e=evidence[i],seed=e.circle;if(!seed||e.conflict)continue
      for(const direction of [-1,1]){let prev=seed
        for(let step=1;step<=8;step++){const j=i+direction*step,k=j-direction,b=history[j],a=history[k]
          if(!b||b.w!==a.w||b.h!==a.h||evidence[j].conflict||evidence[j].circle||Math.abs(evidence[j].t-evidence[k].t)>.18)break
          const hit=trackPatch(a,b,prev)
          if(!hit)break
          const prior=extended.get(j)
          if(prior&&Math.hypot(prior.x-hit.x,prior.y-hit.y)>.18*hit.r){extended.delete(j);evidence[j].conflict=true;break}
          extended.set(j,hit);prev=hit
        }
      }
    }
    let last:Circle|undefined
    const points:BarPoint[]=[]
    for(const [i,e] of evidence.entries()){
      const p=e.circle??extended.get(i)
      if(!p||e.conflict){last=undefined;continue}
      const joined=last&&(last===e.prior||((!e.circle||extended.has(i-1))&&compatible(p,last)&&e.t-evidence[i-1].t<=.18))
      points.push({t:e.t,x:p.x/e.w,y:p.y/e.h,r:p.r/e.w,start:!joined,source:e.circle?'side-ring':'side-template'});last=p
    }
    function trackPatch(a:Observation,b:Observation,p:Circle):Circle|null{
      const w=b.w,h=b.h,rr=p.r,offsets=ringOffsets(w),range=Math.min(18,Math.max(4,Math.round(rr*.9))),candidates:{x:number;y:number;e:number}[]=[]
      const off:number[]=[]
      for(const r of [p.hub,p.hub+1,Math.round(rr*.6),rr-2,rr,rr+2])for(let i=0;i<24;i+=2)off.push(offsets[r][i])
      const start=p.x+w*p.y
      for(let dy=-range;dy<=range;dy+=2)for(let dx=-range;dx<=range;dx+=2){const x=p.x+dx,y=p.y+dy
        if(x<=rr+2||y<=rr+2||x>=w-rr-3||y>=h-rr-3)continue
        const k=x+y*w;let err=0
        for(const o of off)err+=Math.abs(a.gray[start+o]-b.gray[k+o])
        candidates.push({x,y,e:err/off.length})
      }
      candidates.sort((a,b)=>a.e-b.e);const best=candidates[0],alt=best&&candidates.find(c=>Math.hypot(c.x-best.x,c.y-best.y)>3)
      if(!best||!alt||best.e>22||alt.e-best.e<2.8)return null
      const k=best.x+best.y*w
      if(ring(b.gray,k,offsets[rr-2],offsets[rr+2],2)<10||ring(b.gray,k,offsets[Math.max(0,p.hub-1)],offsets[p.hub+1],2)<8)return null
      return {...p,x:best.x,y:best.y}
    }
    return points
  }
  return {push,get points(){return collect()}}
}
