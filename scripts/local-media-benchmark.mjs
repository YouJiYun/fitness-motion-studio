// Run with Node 24 against a local preview: node scripts/local-media-benchmark.mjs [port]
// CHROMIUM_PATH optionally selects an installed Chromium/Edge executable.
import assert from 'node:assert/strict'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright-core'
import {discoverFFmpeg} from './local-media-ffmpeg.mjs'
import {nativeReady} from '../src/native-ready.ts'

const bin=await discoverFFmpeg()
assert.ok(bin,'需要本机 FFmpeg')
const ff=(args)=>promisify(execFile)(bin,['-hide_banner','-y',...args],{windowsHide:true})
const root=resolve('node_modules','.local-media-private')
await mkdir(root,{recursive:true,mode:0o700})
const dir=await mkdtemp(join(root,'bench-')),base=`http://127.0.0.1:${Number(process.argv[2]||5187)}`
let browser
try {
  const inputs=['libx264','libx265'].map(codec=>join(dir,`${codec}.mp4`))
  for(const [i,codec] of ['libx264','libx265'].entries()) await ff(['-v','error','-f','lavfi','-i','testsrc2=s=1280x720:r=30',
    '-f','lavfi','-i','sine=f=523:r=48000','-t','6','-c:v',codec,'-threads','4','-preset','ultrafast','-c:a','aac',inputs[i]])
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH ||
    (process.platform==='win32'?join(process.env['ProgramFiles(x86)'],'Microsoft','Edge','Application','msedge.exe'):undefined)})
  const page=await browser.newPage()
  await page.goto(base+'/api/media-capabilities')
  await page.evaluate(()=>{const i=document.createElement('input');i.type='file';i.multiple=true;document.body.append(i)})
  await page.locator('input').setInputFiles(inputs)
  await page.addScriptTag({content:`window.nativeReady=${nativeReady.toString()}`})
  const direct=await page.evaluate(async()=>{
    window.frame=async blob=>{
      const v=document.createElement('video'),url=URL.createObjectURL(blob),start=performance.now()
      try{
        const event=await new Promise(ok=>{
          const timer=setTimeout(()=>ok('timeout'),5000)
          v.onloadeddata=v.onerror=e=>{clearTimeout(timer);ok(e.type)}
          v.preload='auto';v.src=url
        })
        return {ready:window.nativeReady(v),event,ms:Math.round(performance.now()-start),w:v.videoWidth,h:v.videoHeight}
      }finally{v.onerror=v.onloadeddata=null;v.removeAttribute('src');v.load();URL.revokeObjectURL(url)}
    }
    return Promise.all(Array.from(document.querySelector('input').files,f=>window.frame(f)))
  })
  assert.ok(direct[0].ready,'H.264 应可暂停直读')
  const results=[]
  for(let i=0;i<3;i++) for(const mode of ['native','wasm']){
    const result=await page.evaluate(async mode=>{
      const file=document.querySelector('input').files[1],start=performance.now()
      let out
      if(mode==='native'){
        const r=await fetch('/api/local-transcode',{method:'POST',body:file})
        if(!r.ok) throw Error(await r.text())
        out=await r.blob()
      }else{
        const w=new Worker('/convert-worker.js')
        try {out=await new Promise((ok,no)=>{
          w.onerror=no;w.onmessage=({data})=>{if(data.error)no(Error(data.error));if(data.out)ok(new Blob([data.out],{type:'video/mp4'}))}
          w.postMessage(file)
        })}finally{w.terminate()}
      }
      const ms=Math.round(performance.now()-start)
      window.output=out
      return {mode,ms,bytes:out.size,frame:await window.frame(out)}
    },mode)
    assert.ok(result.frame.ready);results.push(result)
    if(i===2){
      const dl=page.waitForEvent('download')
      await page.evaluate(()=>{const a=document.createElement('a');a.download='output.mp4';a.href=URL.createObjectURL(window.output);a.click()})
      await (await dl).saveAs(join(dir,mode+'.mp4'))
    }
  }
  const hash=async file=>(await ff(['-v','error','-i',file,'-map','0:a:0','-c','copy','-f','hash','-'])).stdout.trim()
  assert.equal(await hash(join(dir,'native.mp4')),await hash(inputs[1]),'AAC 必须原样复制')
  const wasmAudioHash=await hash(join(dir,'wasm.mp4'))
  await ff(['-v','error','-f','lavfi','-i','testsrc2=s=320x240:r=24','-t','3','-an','-c:v','libvpx-vp9',
    '-deadline','realtime','-cpu-used','8',join(dir,'render.webm')])
  await ff(['-v','error','-i',inputs[0],'-t','1','-c','copy',join(dir,'short.mp4')])
  const render=new Blob([await readFile(join(dir,'render.webm'))])
  for(const [label,source] of [['short',new Blob([await readFile(join(dir,'short.mp4'))])],['silent',render]]){
    const form=new FormData();form.append('rendered',render);form.append('source',source)
    const res=await fetch(base+'/api/export-video',{method:'POST',headers:{Origin:base},body:form})
    assert.equal(res.status,200)
    const out=join(dir,`${label}-export.mp4`);await writeFile(out,Buffer.from(await res.arrayBuffer()))
    const {stderr}=await ff(['-i',out,'-map','0','-c','copy','-f','null','-'])
    assert.match(stderr,/Duration: 00:00:03\.00/);assert.match(stderr,/Video: h264/)
    if(label==='silent') assert.doesNotMatch(stderr,/Audio:/)
    else assert.match(stderr,/Audio: aac/)
  }
  console.log(JSON.stringify({direct,results,nativeAACCopied:true,wasmAudioHash,shortAndSilentExport:true},null,2))
} finally {await browser?.close();await rm(dir,{recursive:true,force:true})}
