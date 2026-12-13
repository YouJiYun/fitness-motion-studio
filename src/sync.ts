import type {Exercise,Frame,Rep,View} from './engine'
export const joints=['hip','knee','ankle'] as const
export function descent(frames:Frame[],r:Rep,exercise:Exercise,view:View){
  if(exercise!=='squat'||view!=='side'||!r.complete||r.turn-r.start<.25||r.end<=r.turn)return null
  const seq=frames.filter(f=>f.t>=r.start&&f.t<=r.turn)
  if(seq.length<5||seq[0].t-r.start>.08||r.turn-seq.at(-1)!.t>.08||seq.some((f,i)=>joints.some(k=>f.values[k]==null)||(i>0&&f.t-seq[i-1].t>.13)))return null
  const start=joints.map(k=>seq[0].values[k]!),range=joints.map((k,i)=>start[i]-seq.at(-1)!.values[k]!)
  if(range.some((v,i)=>v<(i===2?6:15)))return null
  const rows=seq.map(f=>{const progress=joints.map((k,i)=>100*(start[i]-f.values[k]!)/range[i]);return {t:f.t,progress,gap:Math.max(...progress)-Math.min(...progress)}})
  if(rows.some(row=>row.progress.some(p=>p < -20||p>120)))return null
  return {rows,peak:rows.reduce((a,b)=>a.gap>=b.gap?a:b),half:joints.map((_,i)=>rows.find(row=>row.progress[i]>=50)!.t)}
}
