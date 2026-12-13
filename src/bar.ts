type Raster={width:number;height:number;data:ArrayLike<number>}
type Plate={x:number;y:number;w:number;h:number;hue:number}
export type XY={x:number;y:number}
export type Bar={left:XY;right:XY;center:XY}

// Restrict the estimate to matching, edge-on coloured bumper plates. Neutral
// plates and arbitrary horizontal lines are deliberately not sufficient.
export function barCandidate({width:w,height:h,data}:Raster):Bar|null{
  const labels=new Uint8Array(w*h),gray=new Uint8Array(w*h)
  for(let i=0;i<labels.length;i++){
    const r=data[4*i],g=data[4*i+1],b=data[4*i+2],max=Math.max(r,g,b),min=Math.min(r,g,b),d=max-min
    gray[i]=(r*3+g*6+b)/10
    if(d<22||d<max*.23||max<45)continue
    const hue=(max===r?(g-b)/d:max===g?2+(b-r)/d:4+(r-g)/d)+6
    labels[i]=1+Math.floor((hue+.5)%6)
  }
  const queue=new Int32Array(w*h),plates:Plate[]=[]
  for(let i=0;i<labels.length;i++){
    const hue=labels[i];if(!hue)continue
    let head=0,tail=1,l=w,r=0,u=h,b=0;queue[0]=i;labels[i]=0
    while(head<tail){
      const j=queue[head++],x=j%w,y=Math.floor(j/w);l=Math.min(l,x);r=Math.max(r,x);u=Math.min(u,y);b=Math.max(b,y)
      for(const n of [x?j-1:-1,x<w-1?j+1:-1,j-w,j+w])if(labels[n]===hue){labels[n]=0;queue[tail++]=n}
    }
    const pw=r-l+1,ph=b-u+1
    if(l<3||r>w-4||u<3||b>h-4||ph<10||ph>w*.28||pw<2||pw/ph>.46||tail/(pw*ph)<.32)continue
    plates.push({x:(l+r)/2,y:(u+b)/2,w:pw,h:ph,hue})
  }
  const found:Bar[]=[]
  for(const a of plates)for(const b of plates){
    const span=b.x-a.x,dy=b.y-a.y
    if(a.hue!==b.hue||span<w*.17||span>7*a.h||span<2.4*a.h||Math.min(a.h,b.h)/Math.max(a.h,b.h)<.83||Math.abs(dy)>span*.09||Math.abs(a.w-b.w)>Math.max(3,.4*a.w))continue
    // Find the shaft by two-sided contrast across its normal, including the
    // exposed sleeves OUTSIDE the plates, not just the gap between them.
    let best=-1,yy=0
    for(let off=-Math.ceil(.13*a.h);off<=.13*a.h;off++){
      const fraction=(from:number,to:number)=>{
        let hits=0,total=0
        for(let x=Math.ceil(from);x<=to;x++){const y=Math.round(a.y+off+dy*(x-a.x)/span),k=y*w+x,j=Math.max(3,Math.round(a.h*.12))*w
          if(x<1||x>=w-1||k-j<0||k+j>=gray.length)return 0
          const diff1=gray[k]-gray[k-j],diff2=gray[k]-gray[k+j];if(diff1*diff2>0&&Math.min(Math.abs(diff1),Math.abs(diff2))>=11)hits++;total++
        }return hits/Math.max(1,total)
      }
      const inner=fraction(a.x+a.w,b.x-b.w),outer=Math.min(fraction(a.x-span*.16,a.x-a.w),fraction(b.x+b.w,b.x+span*.16))
      if(inner>=.60&&outer>=.72&&inner+outer>best){best=inner+outer;yy=off}
    }
    if(best<0)continue
    const lx=a.x+a.w/2,rx=b.x-b.w/2
    const point=(x:number)=>({x:x/w,y:(a.y+yy+dy*(x-a.x)/span)/h})
    found.push({left:point(lx),right:point(rx),center:point((lx+rx)/2)})
  }
  return found.length===1?found[0]:null
}
export function sameBar(a:Bar,b:Bar){
  const span=a.right.x-a.left.x
  return Math.abs((b.right.x-b.left.x)/span-1)<.10&&Math.abs(a.center.x-b.center.x)<span*.16&&Math.abs(a.center.y-b.center.y)<.22
}
export function movingBar(a:Bar,b:Bar,w:number,h:number){return sameBar(a,b)&&Math.hypot((a.center.x-b.center.x)*w,(a.center.y-b.center.y)*h)>=3}
