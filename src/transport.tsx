import {Maximize,Pause,Play,SkipBack,SkipForward,Volume2,VolumeX} from 'lucide-react'
import {useEffect,useState} from 'react'
type Props={video:HTMLVideoElement|null;duration:number;time:number;playing:boolean;speed:number;rate:(v:number)=>void;seek:(v:number)=>void;step:(forward:boolean)=>void;sampled:boolean;phase:string;ranges:readonly {start:number;end:number}[];jump:()=>void;layers:readonly {label:string;on:boolean;change:()=>void}[];error:(msg:string)=>void}
export function Transport({video,duration,time,playing,speed,rate,seek,step,sampled,phase,ranges,jump,layers,error}:Props){
 const [volume,setVolume]=useState(1),[muted,mute]=useState(false)
 useEffect(()=>{if(!video)return;video.volume=volume;video.muted=muted},[video,volume,muted])
 return <div className="transport"><input className="timeSlider" aria-label="训练视频时间" type="range" min="0" max={duration||1} step=".001" value={time} disabled={!duration} onChange={e=>{video?.pause();seek(+e.target.value)}}/>
   <div className="transportRow"><button aria-label={playing?'暂停视频':'播放视频'} disabled={!duration} onClick={()=>{if(video){if(video.paused)video.play().catch(()=>error('播放失败，请重试。'));else video.pause()}}}>{playing?<Pause size={15}/>:<Play size={15}/>}</button>
     <button aria-label="上一采样帧" disabled={!sampled} onClick={()=>step(false)}><SkipBack size={14}/></button><button aria-label="下一采样帧" disabled={!sampled} onClick={()=>step(true)}><SkipForward size={14}/></button><output>{time.toFixed(3)} <small>/ {duration.toFixed(2)} s</small></output>
     <select aria-label="播放速度" value={speed} onChange={e=>{const n=+e.target.value;rate(n);if(video)video.playbackRate=n}}>{[.25,.5,1,1.5,2].map(n=><option key={n} value={n}>{n}×</option>)}</select><small>{phase}</small>
     <span className="transportSpacer"/><button aria-label={muted?'取消静音':'静音'} aria-pressed={muted} onClick={()=>mute(!muted)}>{muted?<VolumeX size={15}/>:<Volume2 size={15}/>}</button><input className="volumeSlider" type="range" aria-label="播放音量" min="0" max="1" step=".05" value={muted?0:volume} onChange={e=>{setVolume(+e.target.value);mute(false)}}/>
     <button aria-label="全屏预览" onClick={()=>{const s=video?.closest('.videoCard');if(document.fullscreenElement)void document.exitFullscreen();else if(s?.requestFullscreen)s.requestFullscreen().catch(()=>error('当前浏览器不支持全屏。'));else error('当前浏览器不支持全屏。')}}><Maximize size={14}/></button></div>
   <div className="validBand"><span>有骨架时段</span><svg viewBox="0 0 100 8" preserveAspectRatio="none" aria-label="绿色代表可用骨架时段">{duration>0&&ranges.map(r=><rect key={r.start} x={100*r.start/duration} y="0" width={Math.max(.2,100*(r.end-r.start)/duration)} height="8" fill="#30D158" onClick={()=>{video?.pause();seek(r.start)}}/>)}</svg><button disabled={!ranges.length} onClick={jump}>定位最近骨架</button></div>
   <div className="layerRow">{layers.map(l=><button key={l.label} aria-pressed={l.on} onClick={l.change}>{l.label}</button>)}</div></div>
}
