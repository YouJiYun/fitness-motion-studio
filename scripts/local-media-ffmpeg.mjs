import {spawn} from 'node:child_process'
import {open, readFile, readdir, stat} from 'node:fs/promises'
import {dirname, delimiter, isAbsolute, join, resolve} from 'node:path'
import {fail} from './local-media-upload.mjs'

const win = process.platform === 'win32'
const names = async dir => readdir(dir,{withFileTypes:true}).catch(()=>[])
const subdirs = async dir => (await names(dir)).filter(x=>x.isDirectory()).map(x=>join(dir,x.name))
let cached

function run(bin, args, {signal,input,probe=false,timeout=200000}={}) {
  return new Promise((ok,no)=>{
    signal?.throwIfAborted()
    const child = spawn(bin,args,{windowsHide:true,stdio:[input ?? 'ignore','pipe','pipe']})
    let log='', progress='', timed=false, tooLong=false
    const kill = ()=>child.kill('SIGKILL')
    const timer=setTimeout(()=>{timed=true;kill()},timeout).unref()
    signal?.addEventListener('abort',kill,{once:true})
    child.stderr.on('data',v=>{log=(log+v).slice(-65536)})
    child.stdout.on('data',v=>{
      progress+=v
      const lines=progress.split('\n'); progress=lines.pop().slice(-1024)
      for (const line of lines) if (line.startsWith('out_time_us=') && Number(line.slice(12))>180_050_000) {
        tooLong=true;kill()
      }
    })
    child.once('error',no)
    child.once('close',code=>{
      clearTimeout(timer);signal?.removeEventListener('abort',kill)
      if(signal?.aborted) no(signal.reason)
      else if(timed) no(fail(504,'本机 FFmpeg 超时'))
      else if(tooLong) no(fail(413,'视频超过 3 分钟'))
      else if(code!==0 && !(probe && /At least one output file must be specified/i.test(log))) {
        // Do not expose host paths, ffmpeg commands, or uploader-controlled metadata.
        const cause=log.match(/Invalid data found when processing input|Decoder not found|Encoder not found|Invalid argument|moov atom not found|Error while decoding|Conversion failed|Stream map .* matches no streams/i)
        no(fail(422,`FFmpeg 失败（${code}${cause?`：${cause[0]}`:''}）`))
      } else ok(log)
    })
  })
}

async function* candidates() {
  for (const key of ['LOCAL_MEDIA_FFMPEG','FFMPEG_PATH','IMAGEIO_FFMPEG_EXE'])
    if(process.env[key] && isAbsolute(process.env[key])) yield process.env[key]
  for (const dir of (process.env.PATH || '').split(delimiter)) if(isAbsolute(dir))
    yield join(dir,win?'ffmpeg.exe':'ffmpeg')
  const here=process.cwd(),parent=dirname(here)
  const envs=[process.env.VIRTUAL_ENV,join(here,'.venv')]
  // Only conventional imageio package locations; never recursively traverse user files.
  for(const name of ['basketball-shot-studio','basketball-shot-analyzer']) {
    envs.push(join(parent,name,'.venv'),join(parent,name,'shot-form-lab','.venv'))
  }
  const sites=[]
  if(win && process.env.LOCALAPPDATA) {
    envs.push(...await subdirs(join(process.env.LOCALAPPDATA,'Programs','Python')))
    if(process.env.APPDATA) for(const py of await subdirs(join(process.env.APPDATA,'Python'))) sites.push(join(py,'site-packages'))
  }
  if(!win && process.env.HOME) for(const py of await subdirs(join(process.env.HOME,'.local','lib'))) sites.push(join(py,'site-packages'))
  for(const env of envs.filter(Boolean)) {
    sites.push(join(env,'Lib','site-packages'))
    if(!win) for(const py of await subdirs(join(env,'lib'))) sites.push(join(py,'site-packages'))
  }
  // uv's per-user wheel cache also contains standalone imageio executables.
  const cache=process.env.UV_CACHE_DIR || (win&&process.env.LOCALAPPDATA?join(process.env.LOCALAPPDATA,'uv','cache'):
    process.env.HOME?join(process.env.HOME,'.cache','uv'):null)
  if(cache) sites.push(...await subdirs(join(cache,'archive-v0')))
  for(const site of sites) {
    const dir=join(site,'imageio_ffmpeg','binaries')
    for(const entry of await names(dir))
      if(entry.isFile() && /^ffmpeg[-\w.]+$/i.test(entry.name) && (!win || entry.name.endsWith('.exe'))) yield join(dir,entry.name)
  }
}
export function discoverFFmpeg() {
  return cached ??= (async()=>{
    for await(const file of candidates()) {
      try {
        if(!(await stat(file)).isFile()) continue
        // fd: stdin is seekable but has no filename. Even nested inputs cannot use file/network.
        const h=await open(file,'r')
        try { await run(file,['-v','error','-protocol_whitelist','fd','-f','u8','-fd','0','-i','fd:','-frames:a','1','-f','null','-'],{input:h.fd,timeout:3000}) }
        finally { await h.close() }
        return resolve(file)
      } catch { /* try the next installed binary */ }
    }
    return null
  })()
}

const maxOut=400*1024*1024
const common=['-hide_banner','-nostdin','-y','-threads','4']
async function mediaInput(bin,file,signal) {
  const h=await open(file,'r')
  try {
    const buf=Buffer.alloc(512);await h.read(buf,0,buf.length,0)
    const tag=buf.toString('latin1',0,4)
    let format
    if(['ftyp','moov','mdat','wide','free'].includes(buf.toString('latin1',4,8))) format='mov'
    else if(buf.readUInt32BE(0)===0x1a45dfa3) format='matroska'
    else if(tag==='RIFF' && buf.toString('latin1',8,12)==='AVI ') format='avi'
    else if(tag==='OggS') format='ogg'
    else if(tag==='FLV\x01') format='flv'
    else if(buf.subarray(0,16).toString('hex')==='3026b2758e66cf11a6d900aa0062ce6c') format='asf'
    else if(buf.readUInt32BE(0)===0x000001ba) format='mpeg'
    else if([[0,188],[4,192],[0,204]].some(([off,n])=>[0,1,2].every(i=>buf[off+n*i]===0x47))) format='mpegts'
    if(!format) throw fail(415,'无法识别自包含视频容器；不支持播放列表或外部引用')
    const args=['-protocol_whitelist','fd','-format_whitelist',format,'-max_pixels','36000000','-f',format,
      ...(format==='mov'?['-enable_drefs','0','-use_absolute_path','0']:[]),'-fd','0','-i','fd:']
    const info=await run(bin,[...common,...args],{input:h.fd,signal,probe:true})
    const dur=/^\s*Duration: (\d+):(\d+):([\d.]+)/m.exec(info)
    const len=dur?Number(dur[1])*3600+Number(dur[2])*60+Number(dur[3]):null
    if(len!==null && len>180.05) throw fail(413,'视频超过 3 分钟')
    const stream=/^\s*Stream #0:\d+[^:\r\n]*: Video: (\w+)([^\r\n]*)/m.exec(info)
    const video=stream?.[1],dimensions=/,\s*(\d{1,5})x(\d{1,5})(?:[\s,]|$)/.exec(stream?.[2]||'')
    if(!video) throw fail(422,'未找到可读取的视频轨')
    return {file,args,len,format,video,width:Number(dimensions?.[1]),height:Number(dimensions?.[2]),audio:/^\s*Stream #0:\d+[^:\r\n]*: Audio: (\w+)/m.exec(info)?.[1]}
  } finally {await h.close()}
}
export async function inspectExport(bin,file,signal) {
  const {width,height,len:duration}=await mediaInput(bin,file,signal)
  if(!width || !height || !duration) throw fail(422,'无法确认导出视频尺寸或时长')
  return {width,height,duration}
}
async function encode(bin,src,opts,out,signal,duration=181) {
  const h=await open(src.file,'r')
  try {
    await run(bin,[...common,'-v','error','-xerror','-progress','pipe:1',...src.args,...opts,
      '-map_metadata','-1','-map_chapters','-1','-t',String(duration),'-fs',String(maxOut),'-movflags','+faststart',out],{signal,input:h.fd})
    const size=(await stat(out)).size
    if(size>=maxOut-65536) throw fail(413,'结果文件超过大小限制')
    if(!size) throw fail(422,'FFmpeg 未产生输出')
  } finally {await h.close()}
}
const h264=['-c:v','libx264','-threads','4','-preset','ultrafast','-pix_fmt','yuv420p']
const aac=['-c:a','aac','-b:a','128k','-ac','2']
async function withAudio(bin,src,opts,out,signal,duration) {
  if(!src.audio) return encode(bin,src,opts,out,signal,duration)
  if(src.audio==='aac') try {return await encode(bin,src,[...opts,'-c:a','copy'],out,signal,duration)}
  catch(e) {if(e.status!==422) throw e}
  return encode(bin,src,[...opts,...aac],out,signal,duration)
}
async function composite(bin,src,files,dir,out,signal){
  let shot
  try{shot=JSON.parse(await readFile(files.shot,'utf8'))}catch{throw fail(400,'shot 无效')}
  if(!shot||Object.keys(shot).length!==4||!['x','y','w','h'].every(k=>Number.isSafeInteger(shot[k])&&shot[k]>=0&&shot[k]<=1280&&shot[k]%2===0)||
    shot.w<2||shot.h<2)throw fail(400,'shot 必须是受限偶数像素矩形')
  const planes=[]
  for(const key of ['rendered','alpha']){
    const p=await mediaInput(bin,files[key],signal)
    if(p.format!=='matroska'||p.video!=='vp8'||!p.len||
      !((p.width===1280&&p.height===720)||(p.width===720&&p.height===1280)))throw fail(422,'需要标准画幅 VP8 叠加层')
    if(shot.x+shot.w>p.width||shot.y+shot.h>p.height)throw fail(400,'shot 越界')
    if(planes.length&&['width','height','len'].some(k=>p[k]!==planes[0][k]))throw fail(422,'叠加层画幅或时长不一致')
    // Windows cannot pass multiple seekable stdin handles. Remux only the
    // validated VP8 stream from each restricted fd into our own container.
    const clean=join(dir,`${key}.webm`),h=await open(p.file,'r')
    try{await run(bin,[...common,'-v','error','-progress','pipe:1',...p.args,'-map','0:v:0','-c:v','copy',
      '-map_metadata','-1','-map_chapters','-1','-t','181',clean],{input:h.fd,signal})}finally{await h.close()}
    planes.push({...p,clean})
  }
  const [{width,height,len}]=planes,{x,y,w,h}=shot
  const graph=`[0:v:0]setpts=PTS-STARTPTS,fps=30,scale=${w}:${h}:out_color_matrix=bt709:out_range=tv,format=yuv420p,setsar=1,pad=${width}:${height}:${x}:${y},tpad=stop_mode=clone:stop_duration=180[base];`+
    `[1:v]scale=out_color_matrix=bt709:out_range=tv,format=yuv420p[col];`+
    `[2:v]extractplanes=y,lut=y='clip((val-16)*255/219,0,255)'[mask];`+
    `[col][mask]alphamerge[fg];[base][fg]overlay=shortest=1[out]`
  await withAudio(bin,src,[...planes.flatMap(p=>['-protocol_whitelist','file','-max_pixels','921600','-f','matroska','-c:v','vp8','-i',p.clean]),
    '-filter_complex_threads','4','-filter_complex',graph,'-map','[out]','-map','0:a:0?',...h264,
    '-colorspace','bt709','-color_range','tv'],out,signal,Math.round(len*30)/30)
  return out
}
export async function convert(bin,files,dir,signal) {
  const src=await mediaInput(bin,files.source,signal)
  const out=join(dir,'out.mp4')
  if(files.alpha)return composite(bin,src,files,dir,out,signal)
  if(!files.rendered) {
    await withAudio(bin,src,['-map','0:v:0','-map','0:a:0?','-vf',
      'scale=trunc(iw*min(1\\,720/max(iw\\,ih))/2)*2:trunc(ih*min(1\\,720/max(iw\\,ih))/2)*2,setsar=1',...h264],out,signal)
    return out
  }
  const render=await mediaInput(bin,files.rendered,signal)
  if(src.len===null) {
    const h=await open(src.file,'r')
    try {await run(bin,[...common,'-v','error','-progress','pipe:1',...src.args,
      '-map','0:v:0','-c','copy','-t','181','-f','null','-'],{input:h.fd,signal})}
    finally {await h.close()}
  }
  const vid=src.audio?join(dir,'video.mp4'):out
  await encode(bin,render,['-map','0:v:0',...(render.video==='h264'?['-c:v','copy']:h264)],vid,signal)
  if(!src.audio) return out
  const audio=join(dir,'audio.m4a')
  await withAudio(bin,src,['-map','0:a:0'],audio,signal)
  // Only our freshly written, single-track files use the file protocol.
  const video=await mediaInput(bin,vid,signal)
  if(!video.len) throw fail(422,'无法确认导出视频时长')
  await run(bin,[...common,'-v','error','-protocol_whitelist','file','-i',vid,'-protocol_whitelist','file','-i',audio,
    '-map','0:v:0','-map','1:a:0','-c','copy','-t',String(video.len+0.005),'-movflags','+faststart',out],{signal})
  return out
}
