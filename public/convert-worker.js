self.onmessage=async({data:blob})=>{
  try{
    importScripts('/runtime/ffmpeg/ffmpeg-core.js')
    const response=await fetch('/runtime/ffmpeg/ffmpeg-core.wasm')
    if(!response.ok)throw new Error('本机转换资源加载失败')
    const core=await self.createFFmpegCore({wasmBinary:new Uint8Array(await response.arrayBuffer())})
    core.setProgress(({progress})=>self.postMessage({progress:Math.max(0,Math.min(99,Math.round(progress*100)))}))
    core.FS.writeFile('input',new Uint8Array(await blob.arrayBuffer()))
    core.exec('-hide_banner','-i','input','-map','0:v:0','-map','0:a:0?','-c:a','aac','-b:a','128k','-ac','2','-t','181','-vf','scale=trunc(iw*min(1\\,720/max(iw\\,ih))/2)*2:trunc(ih*min(1\\,720/max(iw\\,ih))/2)*2','-c:v','libx264','-threads','1','-preset','ultrafast','-pix_fmt','yuv420p','-movflags','+faststart','compatible.mp4')
    if(core.ret!==0)throw new Error('无法解码此视频轨，或设备内存不足。')
    const out=core.FS.readFile('compatible.mp4')
    self.postMessage({out:out.buffer},[out.buffer])
  }catch(e){self.postMessage({error:e.message||String(e)})}
}
