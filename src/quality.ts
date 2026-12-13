import type {Report} from './engine'
export function score(r:Pick<Report,'settings'|'repetitions'>){
  const reps=r.repetitions,s=r.settings,checks:{label:string;pass:boolean;t:number;note:string}[]=[]
  let possible=0
  reps.forEach((p,i)=>{
    const add=(label:string,v:number|null|undefined,target:number|null|undefined,t:number,tolerance:number,minOnly=false)=>{
      if(target==null)return;possible++
      if(!p.complete||v==null)return
      const diff=v-target,pass=minOnly?diff>=0:Math.abs(diff)<=tolerance
      checks.push({label:`第 ${i+1} 次 · ${label}`,pass,t,note:`实测 ${v.toFixed(2)} / 目标 ${target.toFixed(2)}。${pass?'符合本次目标。':minOnly?'未达到本次指定深度；先复核侧面拍摄，再与教练确认目标范围。':diff>0?'本阶段较目标慢；复核起止点并按选定节拍练习。':'本阶段较目标快；复核起止点并按选定节拍练习。'}`})
    }
    if(s.exercise==='powerClean'){
      add('人工承接至站起（s）',p.manual?p.end-p.turn:null,s.recoverTime,p.turn,.25)
      const m=p.catchAngles?.find(m=>m.key==='knee')
      const target=s.catchKnee??null
      if(target!=null){possible++;if(p.complete&&p.manual&&m?.value!=null){const pass=Math.abs(m.value-target)<=10;checks.push({label:`第 ${i+1} 次 · 接杠观察点膝内夹角`,t:m.t??p.turn,pass,note:`实测 ${m.value.toFixed(1)}° / 自选目标 ${target}°（±10°）。${pass?'符合本次目标。':'复核是否选对承接帧及侧面机位，再比较目标。'}`})}}
    }else{
      const peak=p.peaks.find(p=>p.key==='depth')
      if(s.exercise==='squat'&&s.view==='side')add('深度（倍股长）',peak?.inferred?null:peak?.value,s.depth,peak?.t??p.turn,0,true)
      add('下降（s）',p.down?.value,s.down,s.exercise==='squat'?p.start:p.turn,.25);add('上升（s）',p.up?.value,s.up,s.exercise==='squat'?p.turn:p.start,.25)
    }
  })
  const coverage=possible?checks.length/possible:0
  return {value:coverage>=.6&&checks.length?Math.round(100*checks.filter(c=>c.pass).length/checks.length):null,coverage,possible,checks}
}
