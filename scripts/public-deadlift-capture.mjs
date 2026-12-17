// From the repo root, after building: node scripts/public-deadlift-capture.mjs <lift-probe.mp4> [dist-dir]
// Only the known DVIDS Barbell Deadlift excerpt is accepted; no existing profile or service is used.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises'
import {join, resolve} from 'node:path'
import {chromium} from 'playwright-core'
import {preview} from 'vite'
import {discoverFFmpeg, inspectExport} from './local-media-ffmpeg.mjs'
import {exportStore} from './local-media-storage.mjs'

const repo=process.cwd(), dist=resolve(process.argv[3]||'dist'), docs=resolve('docs','images')
const name='DVIDS Barbell Deadlift.mp4', time=10.48
const digest=b=>createHash('sha256').update(b).digest('hex')
assert.ok(process.argv[2],'Supply the public 15-second lift-probe.mp4 excerpt.')
const source=await readFile(process.argv[2])
assert.equal(digest(source),'08f55f87f6f58af568dded5db2f50578b716b4d679a73be376fa44a1189f33d3')
const ff=await discoverFFmpeg()
assert.ok(ff,'A compatible local FFmpeg is required.')
const build=digest(await readFile(join(dist,'index.html')))
const results=resolve('test-results')
await mkdir(results,{recursive:true})
const run=await mkdtemp(join(results,'dvids-')), work=resolve('DVIDS-Public-Demo')
assert.doesNotMatch(work,/\\(?:Users|Documents and Settings)\\/i,'Capture from a checkout outside a personal profile.')
// Exclusive mkdir: never reuse (or delete) an existing demo or production library.
for(const dir of [work,join(work,'node_modules'),join(run,'profile'),join(run,'config'),join(run,'scratch')])await mkdir(dir)
Object.assign(process.env,{LOCAL_MEDIA_FFMPEG:ff,LOCALAPPDATA:join(run,'config'),TMP:join(run,'scratch'),TEMP:join(run,'scratch')})
process.chdir(work)
const {createMediaMiddleware}=await import('./local-media.mjs')
const images=['studio-overview','split-2d-3d','exported-video-frame','archive-library']
const shotPath=k=>join(run,k+'.png')
let server,ctx
try{
  server=await preview({configFile:false,root:work,publicDir:false,build:{outDir:dist},logLevel:'error',
    preview:{host:'127.0.0.1',port:54191,strictPort:true,cors:false,open:false},
    plugins:[{name:'isolated-media',configurePreviewServer(s){const media=createMediaMiddleware(work)
      s.middlewares.use((req,res,next)=>req.url.startsWith('/api/')?media(req,res,next):next())}}]})
  const origin=`http://127.0.0.1:${server.httpServer.address().port}`
  assert.notEqual(server.httpServer.address().port,5187)
  const library=async()=>{const r=await fetch(origin+'/api/exports');assert.ok(r.ok);return r.json()}
  const initial=await library()
  assert.deepEqual(initial.items,[]);assert.equal(initial.directory,join(work,'exports'))
  ctx=await chromium.launchPersistentContext(join(run,'profile'),{executablePath:process.env.CHROMIUM_PATH||'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    headless:true,viewport:{width:1440,height:960},locale:'zh-CN',acceptDownloads:true,downloadsPath:join(run,'scratch'),serviceWorkers:'block',
    args:['--enable-unsafe-swiftshader','--autoplay-policy=no-user-gesture-required','--disable-background-networking']})
  await ctx.route('**/*',r=>!/^https?:/.test(r.request().url())||new URL(r.request().url()).origin===origin?r.continue():r.abort())
  const page=ctx.pages()[0], btn=n=>page.getByRole('button',{name:n,exact:true}), sourceVideo=page.locator('.sourceStage video')
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.goto(origin)
  const bundle=await page.locator('script[type=module][src]').first().getAttribute('src')
  if(process.env.CAPTURE_BUNDLE)assert.equal(bundle,'/assets/'+process.env.CAPTURE_BUNDLE)
  await page.locator('.rail .privateCheck input').check()
  await page.locator('input[type=file]').setInputFiles({name,mimeType:'video/mp4',buffer:source})
  await page.locator('.decodeChip').waitFor()
  await page.getByRole('tab',{name:'设置与精细'}).click()
  await btn('传统硬拉').click();await btn('侧面').click();await btn('开始分析').click()
  await page.locator('.videoCard .signals').waitFor({timeout:360000})
  const trace=page.locator('.backTrace')
  await trace.locator('button').click()
  await trace.locator('small').filter({hasText:/背侧轮廓仅在本次使用|背侧轮廓已缓存|已恢复本机背侧轮廓/}).waitFor({timeout:180000})
  await trace.locator('button').click()
  await page.getByRole('tab',{name:/问题预警/}).click()
  await sourceVideo.evaluate((v,t)=>{v.pause();v.currentTime=t},time)
  await page.waitForFunction(t=>{const v=document.querySelector('.sourceStage video');return !v.seeking&&Math.abs(v.currentTime-t)<.002&&Math.abs(+document.querySelector('.timeSlider').value-t)<.002},time)
  await page.locator('.sourceStage [data-spine="neutral"]').waitFor()
  // Read the same props passed to the visible Signals view. Never inject frames, change state,
  // or reimplement the app's interpolation: a missing reading must stay null.
  const evidence=await page.locator('.signals').evaluate((el,t)=>{
    const key=Object.keys(el).find(k=>k.startsWith('__reactFiber$'))
    let node=el[key], p
    for(;node&&!p;node=node.return){
      p=[node.memoizedProps,node.alternate?.memoizedProps].find(x=>x?.frames&&x.frame&&Array.isArray(x.alerts)&&Math.abs(x.time-t)<.002)
    }
    if(!p)throw Error('Could not inspect synchronized displayed frame')
    const bent=p.frames.filter(f=>f.people===1&&f.values.trunk>=40)
    const measured=bent.filter(f=>f.spineCalibrated&&Number.isFinite(f.backAngle))
    return {videoTime:document.querySelector('.sourceStage video').currentTime,frameTime:p.frame.t,angle:p.frame.backAngle??null,spineCalibrated:p.frame.spineCalibrated,
      trace:document.querySelector('.backTrace button').textContent,hud:document.querySelector('.alertHud').textContent,
      active:p.alerts.filter(a=>t>=a.start&&t<=a.end).map(a=>a.code),alerts:p.alerts.length,
      surface:document.querySelectorAll('.sourceStage [data-back="surface"]').length,
      floating:[...document.querySelectorAll('.sourceStage svg text')].map(e=>e.textContent).filter(s=>/背弧|背曲|背侧|腰背/.test(s)),
      bent:{criterion:'single person; trunk tilt ≥40°',samples:bent.length,measured:measured.length,
        examples:measured.slice(0,5).map(f=>({t:f.t,angle:f.backAngle}))}}
  },time)
  console.log('10.48 s:',JSON.stringify(evidence))
  assert.ok(evidence.angle===0||evidence.angle===null);assert.ok(!evidence.spineCalibrated)
  assert.match(evidence.trace,/≈0(?:\.0+)?°|—/);assert.ok(Math.abs(evidence.frameTime-time)<.06)
  assert.doesNotMatch(evidence.hud,/背弧/);assert.ok(!evidence.active.some(code=>/^back-(15|20)/.test(code)))
  assert.equal(evidence.surface,0);assert.deepEqual(evidence.floating,[])
  const top=()=>page.evaluate(()=>window.scrollTo(0,0))
  await top();await page.screenshot({path:shotPath(images[0])})
  await btn('2D+3D 同屏').click();await page.locator('.worldPane svg[role=img]').waitFor()
  await page.locator('.calibrationToggle').click();await page.locator('.markTools').waitFor()
  await top();await page.screenshot({path:shotPath(images[1])})
  await btn('导出复盘视频').click()
  const panel=page.getByRole('dialog',{name:'导出分析视频'})
  await panel.getByLabel('画幅').selectOption('landscape')
  await panel.getByRole('button',{name:'生成分析视频'}).click()
  const link=panel.locator('a[download]')
  await link.waitFor({timeout:360000})
  const wait=page.waitForEvent('download');await link.click()
  const video=join(run,'deadlift.mp4');await (await wait).saveAs(video)
  assert.deepEqual((await library()).items,[])
  const dimensions=await inspectExport(ff,video,new AbortController().signal)
  assert.equal(dimensions.width,1280);assert.equal(dimensions.height,720);assert.ok(Math.abs(dimensions.duration-15)<.1)
  execFileSync(ff,['-loglevel','error','-i',video,'-vf',`select=eq(n\\,${Math.floor(time*30)})`,'-frames:v','1','-map_metadata','-1',shotPath(images[2])])
  const record=await exportStore(work).save(video,{sourceName:name,exercise:'deadlift',layout:'landscape',alertCount:evidence.alerts,...dimensions},new AbortController().signal)
  const registered=(await library()).items
  assert.deepEqual(registered.map(x=>x.id),[record.id]);assert.equal(registered[0].sourceName,name)
  const exportedHash=digest(await readFile(video))
  assert.equal(digest(await readFile(registered[0].localPath)),exportedHash)
  await page.reload();await page.getByRole('button',{name:/^成品与归档/}).first().click()
  const card=page.locator('.finishedCard');await card.first().waitFor();assert.equal(await card.count(),1)
  const previewVideo=card.locator('video')
  await top();await page.mouse.move(0,0)
  // Play a real archive preview, give Chromium's controls time to fade, and wait
  // for the compositor (readyState/seeked alone can still leave the spinner visible).
  const presented=await previewVideo.evaluate(async(v,t)=>{
    v.muted=true
    await new Promise(resolve=>{v.addEventListener('seeked',resolve,{once:true});v.currentTime=t-4})
    await v.play()
    return new Promise((resolve,reject)=>{
      const timeout=setTimeout(()=>reject(Error('Archive preview did not present post-seek frames')),12000)
      const frame=(_,m)=>{if(m.mediaTime<t)return v.requestVideoFrameCallback(frame)
        clearTimeout(timeout);resolve({seconds:m.mediaTime,presentedFrames:m.presentedFrames})}
      v.requestVideoFrameCallback(frame)
    })
  },time)
  assert.ok(presented.seconds<time+.25&&presented.presentedFrames>3)
  await page.screenshot({path:shotPath(images[3])});await previewVideo.evaluate(v=>v.pause())
  assert.deepEqual(errors,[]);assert.equal(digest(await readFile(join(dist,'index.html'))),build,'Build changed during capture')
  await writeFile(join(run,'evidence.json'),JSON.stringify({bundle,sourceSHA256:digest(source),exportedHash,dimensions,presented,evidence},null,2))
  for(const image of images){
    const png=await readFile(shotPath(image)),chunks=[png.subarray(0,8)]
    for(let i=8;i<png.length;){
      const end=i+12+png.readUInt32BE(i);assert.ok(end<=png.length)
      if(['IHDR','IDAT','IEND'].includes(png.toString('ascii',i+4,i+8)))chunks.push(png.subarray(i,end))
      i=end
    }
    await writeFile(join(docs,image+'.png'),Buffer.concat(chunks))
  }
  console.log('Evidence:',join(run,'evidence.json'))
}finally{
  await ctx?.close();await server?.close();process.chdir(repo)
  for(const dir of ['profile','scratch','config'])await rm(join(run,dir),{recursive:true,force:true,maxRetries:5,retryDelay:200})
  await rm(work,{recursive:true,maxRetries:5,retryDelay:200})
}
