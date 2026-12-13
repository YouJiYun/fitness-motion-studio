// node scripts/export-check.mjs <short public, licensed audible MP4> <output dir>
// Set FFMPEG_PATH and CHROMIUM_PATH when the executables are not on PATH.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdir,readFile,rm,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright-core'
import {createServer} from 'vite'

const [clip,out='test-results/export-check']=process.argv.slice(2)
if(!clip)throw Error('Provide a short publishable video with an audio track.')
await mkdir(out,{recursive:true})
const src=await readFile(clip),ff=process.env.FFMPEG_PATH||'ffmpeg'
const muted=join(out,'export-check-muted-input.mp4')
execFileSync(ff,['-loglevel','error','-i',clip,'-map','0:v:0','-c','copy','-an','-y',muted])
const cacheDir=resolve('node_modules',`.export-check-${process.pid}`)
const app=await createServer({cacheDir,server:{host:'127.0.0.1',port:0,open:false},logLevel:'error',
  optimizeDeps:{include:['react','react/jsx-runtime','react-dom/server','react-dom/client','@mediapipe/tasks-vision','lucide-react']},
  plugins:[{name:'export-check-page',configureServer(server){
    server.middlewares.use('/export-fixture',(_req,res)=>{res.setHeader('content-type','text/html');res.end('<meta charset="utf-8"><input type="file"><div id="panel"></div>')})
  }}]})
let browser
try{
  await app.listen()
  const origin=`http://127.0.0.1:${app.httpServer.address().port}`
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',args:['--enable-unsafe-swiftshader','--autoplay-policy=no-user-gesture-required']})
  const page=await browser.newPage({acceptDownloads:true}),outside=[]
  await page.route('**/*',r=>{
    if(/^https?:/.test(r.request().url())&&new URL(r.request().url()).origin!==origin){outside.push(r.request().url());return r.abort()}
    return r.continue()
  })
  await page.goto(origin+'/export-fixture');await page.locator('input').evaluate(el=>{el.multiple=true})
  await page.locator('input').setInputFiles([{name:'original.mp4',mimeType:'video/mp4',buffer:src},{name:'playable-muted.mp4',mimeType:'video/mp4',buffer:await readFile(muted)}])
  const info=await page.evaluate(async()=>{
    const [blob,muted]=document.querySelector('input').files,url=URL.createObjectURL(muted),v=document.createElement('video')
    v.src=url;v.muted=true;v.preload='auto'
    await new Promise((ok,no)=>{v.onloadeddata=ok;v.onerror=no})
    const {videoWidth:w,videoHeight:h,duration}=v
    const {defaults,measure,chooseSide,segment}=await import('/src/engine.ts')
    const {withTrunk}=await import('/src/trunk.ts'),{analyze}=await import('/src/inference.ts')
    const {buildAlerts}=await import('/src/alerts.ts')
    const raw=await analyze(url,new AbortController().signal,()=>{}),side=chooseSide(raw)
    const settings={...defaults,exercise:'deadlift'},frames=raw.map(r=>withTrunk(measure(r,w,h,'side',side),w,h,side,null,null)),reps=segment(frames,'deadlift','side')
    const {sideTracker,detectSideRings}=await import('/src/bar-track.ts'),tracker=sideTracker(),c=document.createElement('canvas')
    c.width=202;c.height=Math.round(h*202/w);const ctx=c.getContext('2d',{willReadFrequently:true})
    for(let i=0;i/10<duration-.002;i++){
      const t=i/10
      if(i)await new Promise(ok=>{v.onseeked=ok;v.currentTime=t})
      ctx.drawImage(v,0,0,c.width,c.height)
      const near=raw.reduce((a,b)=>Math.abs(a.t-t)<Math.abs(b.t-t)?a:b)
      tracker.push(t,detectSideRings(ctx.getImageData(0,0,c.width,c.height),Math.abs(t-near.t)<.12?near:{t,points:[],people:0}))
    }
    await new Promise(ok=>{v.onseeked=ok;v.currentTime=0})
    const barPoints=tracker.points,alerts=buildAlerts(frames,reps,'deadlift','side',side,w,h,barPoints)
    const props={url,blob,w,h,duration,frames,side,reps,alerts,barPoints,settings,name:'DVIDS 公开硬拉 · 动作复盘'}
    const {exportVideo}=await import('/src/video-export.ts'),{mount}=await import('/scripts/export-check-fixture.tsx')
    window.fixture={props,exportVideo,original:v}
    mount(props)
    return {duration,w,h,originalTime:v.currentTime,samples:frames.length,good:frames.filter(f=>f.spineNodes).length,knee:frames.filter(f=>f.values.knee!=null).length,bar:barPoints.length,alerts:alerts.length}
  })
  assert.ok(info.good>0,'Need visible public human movement for measured overlay checks')
  const frameCount=Math.ceil(info.duration*30-1e-8)
  const inspect=await page.evaluate(async()=>{
    const {props:p}=window.fixture,{renderer}=await import('/src/export-render.tsx'),{layout,contain}=await import('/src/export-layout.ts')
    const v=window.fixture.original,t=p.frames.find(f=>f.spineNodes).t
    // Independent positive controls (not used in the published real footage).
    const alerts=[{code:'qa-1',start:0,end:p.duration,peak:.2,level:'warning',joint:'髋',evidence:'控制样本 A'},
      {code:'qa-2',start:0,end:p.duration,peak:.6,level:'notice',joint:'背部',evidence:'控制样本 B'}]
    const f=p.frames.find(f=>f.t===t),input={...p,alerts,frames:p.frames.map(f=>({...f,backAngle:22})),barPoints:[{t:t-.04,x:.1,y:.3},{t,x:.25,y:.3}]}
    window.fixture.qa=input
    const r=renderer(input,'portrait');await r.draw(v,t,new AbortController().signal)
    const c=r.canvas.getContext('2d'),{panel,stage}=layout('portrait'),shot=contain(stage,p.w,p.h)
    const pixel=(x,y)=>Array.from(c.getImageData(Math.round(x),Math.round(y),1,1).data).slice(0,3)
    const gx=panel.x+38,gw=panel.w-60,gy=panel.y+169,gh=panel.h-310,ay=gy+gh+56
    return {peakA:pixel(gx+.2/p.duration*gw,ay+9),peakB:pixel(gx+.6/p.duration*gw,ay+27),
      cursor:pixel(gx+t/p.duration*gw,gy+4),back:pixel(gx+f.t/p.duration*gw+2,gy+gh*(1-22/180)),
      trail:pixel(shot.x+shot.w*.18,shot.y+shot.h*.3)}
  })
  for(const [rgb,target] of [[inspect.peakA,[251,113,133]],[inspect.peakB,[251,191,36]]])assert.ok(rgb.every((v,i)=>Math.abs(v-target[i])<=25),`peak color: ${rgb}`)
  assert.ok(inspect.cursor.every(x=>x>130));assert.ok(inspect.trail[0]>175&&inspect.trail[1]<180)
  for(const [mode,w,h] of [['portrait',720,1280],['landscape',1280,720]]){
    await page.getByRole('combobox').selectOption(mode)
    await page.getByRole('button',{name:'生成分析视频'}).click()
    const link=page.getByRole('link',{name:'下载分析视频（MP4）'})
    await link.waitFor({timeout:120000}).catch(async e=>{throw Error(`${e} ${await page.locator('#panel').innerText()}`)})
    assert.match(await page.getByRole('status').innerText(),/AAC 原声/)
    const [download]=await Promise.all([page.waitForEvent('download'),link.click()])
    const file=join(out,`export-${mode}.mp4`);await download.saveAs(file)
    const log=execFileSync(ff,['-hide_banner','-i',file,'-map','0:v:0','-f','framemd5','-'],{encoding:'utf8',stdio:['ignore','pipe','pipe']})
    assert.equal(log.split('\n').filter(l=>/^0,/.test(l)).length,frameCount)
    assert.match(log,new RegExp(`#dimensions 0: ${w}x${h}`));assert.match(log,/#tb 0: 1\/30/)
    const {spawnSync}=await import('node:child_process')
    const metadata=spawnSync(ff,['-hide_banner','-i',file],{encoding:'utf8'}).stderr
    assert.match(metadata,/Video: h264/);assert.match(metadata,/Audio: aac/)
    const dur=metadata.match(/Duration: (\d+):(\d+):([\d.]+)/)
    assert.ok(Math.abs(+dur[1]*3600+ +dur[2]*60+ +dur[3]-frameCount/30)<.07)
    const snap=join(out,`export-${mode}.png`)
    execFileSync(ff,['-loglevel','error','-ss',String(info.duration/2),'-i',file,'-frames:v','1','-y',snap])
    const rgb=execFileSync(ff,['-loglevel','error','-i',snap,'-f','rawvideo','-pix_fmt','rgb24','-'],{maxBuffer:5e6})
    const region=(x,y,w0,h0,pred)=>{let n=0;for(let j=y;j<y+h0;j++)for(let i=x;i<x+w0;i++){const o=(j*w+i)*3;if(pred(rgb[o],rgb[o+1],rgb[o+2]))n++}return n}
    const green=(r,g,b)=>g>115&&g>r+55&&g>b+15
    const px=mode==='portrait'?24:764,py=mode==='portrait'?795:96,ph=mode==='portrait'?449:588,pw=mode==='portrait'?672:492
    assert.ok(region(px+36,py+166,pw-54,ph-300,green)>5,'measured knee curve in decoded video')
    assert.ok(region(50,280,610,180,(r,g,b)=>Math.max(r,g,b)>110)>1500,'source footage in decoded video')
    assert.ok(region(24,12,370,32,(r,g,b)=>r>160&&g>95&&r>g+50&&g>b+28)>90,'finished video header')
  }
  // Source player is not played/seeked by export, including cancellation.
  await page.getByRole('button',{name:'生成分析视频'}).click()
  await page.getByRole('button',{name:'取消导出'}).click()
  await page.getByText('已取消导出，原片不变。').waitFor()
  assert.deepEqual(await page.evaluate(()=>[window.fixture.original.paused,window.fixture.original.currentTime]),[true,info.originalTime])
  const qa=await page.evaluate(async()=>{
    const {exportVideo,qa:p}=window.fixture
    const out=await exportVideo({...p,upper:true,duration:1,name:'测试标记（非真实检测）'},'portrait',new AbortController().signal)
    return {mp4:Array.from(new Uint8Array(await out.blob.arrayBuffer())),detail:out.detail}
  })
  assert.match(qa.detail,/AAC 原声/)
  const markerClip=join(out,'export-control-markers.mp4')
  await writeFile(markerClip,Uint8Array.from(qa.mp4))
  const markerRGB=execFileSync(ff,['-loglevel','error','-ss','0.3','-i',markerClip,'-frames:v','1','-f','rawvideo','-pix_fmt','rgb24','-'],{maxBuffer:5e6})
  const read=(x,y)=>[...markerRGB.subarray((720*y+x)*3,(720*y+x)*3+3)]
  for(const [x,y,target] of [[184,1168,[251,113,133]],[429,1186,[251,191,36]]]){
    const rgb=read(x,y);assert.ok(rgb.every((v,i)=>Math.abs(v-target[i])<42),`encoded peak at ${x},${y}: ${rgb}`)
  }
  let probes=0,unexpectedPost=0
  await page.route('**/api/media-capabilities',r=>{probes++;return r.fulfill({status:404,body:'static hosting'})})
  await page.route('**/api/export-video',r=>{unexpectedPost++;return r.abort()})
  await page.evaluate(()=>{
    const orig=window.MediaRecorder
    window.recorders=[]
    window.MediaRecorder=class extends orig{
      constructor(...args){super(...args);window.recorders.push(this)}
    }
    // The advertised-unavailable service must never trigger the CFR encoder.
    window.encodes=0
    class ForbiddenEncoder{static isConfigSupported(){window.encodes++;throw Error('offline path attempted deterministic encoding')}}
    Object.defineProperty(window,'VideoEncoder',{value:ForbiddenEncoder,configurable:true})
  })
  await page.getByRole('button',{name:'生成分析视频'}).click()
  const offlineLink=page.getByRole('link',{name:'下载分析视频（WEBM）'})
  await offlineLink.waitFor({timeout:45000}).catch(async e=>{throw Error(`${e} ${await page.locator('#panel').innerText()}`)})
  assert.match(await page.getByRole('status').innerText(),/MediaRecorder 实时回退.*WEBM.*保留原声/i)
  const [recDownload]=await Promise.all([page.waitForEvent('download'),offlineLink.click()])
  const recFile=join(out,'export-offline-audio.webm');await recDownload.saveAs(recFile)
  const infoLog=(await import('node:child_process')).spawnSync(ff,['-hide_banner','-i',recFile],{encoding:'utf8'}).stderr
  assert.match(infoLog,/Video: vp8/);assert.match(infoLog,/Audio: opus/)
  const pixels=execFileSync(ff,['-loglevel','error','-i',recFile,'-map','0:v:0','-fps_mode','passthrough','-f','framemd5','-'],{encoding:'utf8'})
  assert.ok(pixels.split('\n').filter(l=>/^0,/.test(l)).length>info.duration*12,'real-time camera/HUD records moving frames')
  const pcm=file=>{const b=execFileSync(ff,['-loglevel','error','-i',file,'-vn','-ar','8000','-ac','1','-f','s16le','-']);return new Int16Array(b.buffer,b.byteOffset,b.byteLength/2)}
  const a=pcm(clip),b=pcm(recFile),sample=8000
  assert.ok(Math.abs(b.length/sample-info.duration)<.45,'recorded audio duration')
  // Correlate actual decoded waveform, not just track metadata or a silent destination.
  let best=0,bestLag=0
  for(let offset=-2400;offset<=2400;offset++){
    let dot=0,aa=0,bb=0
    for(let i=3000;i<Math.min(a.length,b.length)-2600;i+=13){dot+=a[i]*b[i+offset];aa+=a[i]**2;bb+=b[i+offset]**2}
    const r=dot/Math.sqrt(aa*bb||1);if(r>best){best=r;bestLag=offset}
  }
  assert.ok(best>.55,`recorded audio matches original waveform: ${best}`)
  assert.ok(Math.abs(bestLag/sample)<.18,`audio offset: ${bestLag/sample}`)
  await page.getByRole('button',{name:'生成分析视频'}).click()
  await page.getByRole('status').filter({hasText:/MediaRecorder 实时合成/}).waitFor()
  await page.getByRole('button',{name:'取消导出'}).click()
  await page.getByText('已取消导出，原片不变。').waitFor()
  const noAudio=await page.evaluate(async()=>{
    const {exportVideo,props}=window.fixture,muted=document.querySelector('input').files[1]
    const r=await exportVideo({...props,blob:muted,duration:.5},'landscape',new AbortController().signal)
    return {bytes:r.blob.size,detail:r.detail,audio:r.audio}
  })
  assert.ok(noAudio.bytes>5000);assert.equal(noAudio.audio,false);assert.match(noAudio.detail,/无音轨/)
  const cleanup=await page.evaluate(()=>({encodes:window.encodes,clean:window.recorders.every(r=>r.state==='inactive'&&r.stream.getTracks().every(t=>t.readyState==='ended')),original:window.fixture.original.currentTime}))
  assert.deepEqual(cleanup,{encodes:0,clean:true,original:info.originalTime});assert.equal(unexpectedPost,0);assert.equal(probes,3);assert.deepEqual(outside,[])
  const offline={waveformCorrelation:best,audioLagSeconds:bestLag/sample,duration:b.length/sample,cleanup,unexpectedPost,probes}
  await writeFile(join(out,'export-check.json'),JSON.stringify({info,frameCount,inspect,regions:true,cancellation:true,offline,outside},null,2))
  console.log('PASS',JSON.stringify({info,frameCount,inspect,offline,out}))
}finally{await browser?.close();await app.close();await rm(cacheDir,{recursive:true,force:true});await rm(muted,{force:true})}
