import type {Box,Detailed} from './dense'
export type DetailTrack={key:string;roi?:Box;rows:Detailed[]}
export type DetailBank={schema:2;active:string;tracks:DetailTrack[]}
export const subjectKey=(roi?:Box)=>roi?'box:'+JSON.stringify([roi.x,roi.y,roi.w,roi.h]):'single'
export const usable=(r?:Detailed)=>!!r?.points.some(p=>p.visibility>=.45&&Number.isFinite(p.x+p.y)&&p.x>=0&&p.x<=1&&p.y>=0&&p.y<=1)
export function heldRow(rows:Detailed[],time:number){
  let l=0,h=rows.length
  while(l<h){const mid=(l+h)>>1;if(rows[mid].t<=time+.00001)l=mid+1;else h=mid}
  const prev=rows[l-1]
  return prev&&time-prev.t<=.26&&usable(prev)?prev:undefined
}
export function mergeRows(old:Detailed[],fresh:Detailed[],lo:number,hi:number){
  return [...old.filter(r=>r.t<lo||r.t>hi),...fresh].sort((a,b)=>a.t-b.t)
}
export function sharesAnchors(old:Detailed[],fresh:Detailed[]){
  const index=new Map(old.map(r=>[r.t,r]));let matches=0
  for(const r of fresh){
    const ref=index.get(r.t);if(!ref)continue
    const anchors=[5,6,11,12].filter(i=>ref.points[i]?.visibility>=.45&&r.points[i]?.visibility>=.45)
    if(anchors.length<2)continue
    if(anchors.some(i=>Math.hypot(ref.points[i].x-r.points[i].x,ref.points[i].y-r.points[i].y)>.045))return false
    matches++
  }
  return matches>0
}
