// Real-app regression and benchmark. Only use the licensed, audible 15-second DVIDS deadlift excerpt.
import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {readFile,mkdir,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
const [clip,other,out]=process.argv.slice(2)
if(!clip||!other||!out||!process.env.FFMPEG_PATH)throw Error('Provide the public deadlift excerpt, a second public clip, output folder and FFMPEG_PATH.')
const root='http://127.0.0.1:5187',browser=await chromium.launch({channel:'msedge',args:['--enable-unsafe-swiftshader']})
const ctx=await browser.newContext({viewport:{width:1440,height:900}}),p=await ctx.newPage()
p.setDefaultTimeout(30000)
const name='传统硬拉 · DVIDS 公开示范.mp4',id=new Date().toISOString(),otherName='高翻 · DVIDS 公开示范.mp4'
const button=n=>p.getByRole('button',{name:n,exact:true}),entry=n=>p.locator('.rail .shelfEntry').filter({hasText:n}),dialog=p.locator('.exportModal')
const load=async(file,name)=>p.locator('input[type=file]').setInputFiles({name,buffer:await readFile(file),mimeType:'video/mp4'})
const items=async()=>(await(await ctx.request.get(root+'/api/exports')).json()).items
const before=new Set((await items()).map(r=>r.id))
await mkdir(out,{recursive:true})
try{
  await p.goto(root)
  await load(clip,name);await button('传统硬拉').click();await button('开始分析').click()
  await entry(name).getByText('已分析').waitFor({timeout:180000})
  await p.waitForFunction(()=>/端面运动已验证|未确认移动端面|端面轨迹未完成/.test(document.querySelector('.saveStatus')?.textContent??''),null,{timeout:150000})
  const pose=await p.locator('.saveStatus').innerText()
  await load(other,otherName);await entry(otherName).getByText('待分析').waitFor();await entry(name).click()
  await p.locator('.signals').waitFor();const active=await p.evaluate(()=>localStorage.getItem('hengdong.activeVideoId'))
  await p.reload();await p.getByRole('heading',{name,exact:true}).waitFor();await p.locator('.signals').waitFor()
  assert.equal(await p.evaluate(()=>localStorage.getItem('hengdong.activeVideoId')),active)
  await p.locator('.sourceStage video').evaluate(e=>{e.currentTime=5});await p.waitForTimeout(500)
  await p.screenshot({path:join(out,'public-review-studio.png')})
  await button('导出复盘视频').click();const reuse=await dialog.locator('.reuseStatus').innerText();assert.match(reuse,/无需重新识别/)
  assert.equal(await dialog.getByText('一键分析并生成复盘视频').count(),0)
  await dialog.getByLabel('画幅').selectOption('landscape')
  const modelRequests=[],seeks=[]
  p.on('request',req=>{if(/pose_landmarker_full\.task/.test(req.url()))modelRequests.push(req.url())})
  await p.exposeFunction('qaObserveSeek',t=>seeks.push(t))
  await p.evaluate(()=>{const d=Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype,'currentTime');Object.defineProperty(HTMLMediaElement.prototype,'currentTime',{...d,set(t){window.qaObserveSeek(t);return d.set.call(this,t)}})
    const fetch=window.fetch;window.fetch=function(url,options){if(String(url)==='/api/export-video'&&options?.body instanceof FormData)window.qaParts=[...options.body.keys()];return fetch.apply(this,arguments)}
  })
  const started=Date.now(),request=p.waitForRequest(r=>r.url()===root+'/api/export-video'&&r.method()==='POST',{timeout:150000})
  await dialog.getByRole('button',{name:'生成分析视频'}).click()
  await request;const uploadMs=Date.now()-started
  assert.ok((await p.evaluate(()=>window.qaParts)).includes('alpha'),'Expected a separate alpha stream')
  await dialog.getByLabel('本机成品路径').waitFor({timeout:180000})
  const totalMs=Date.now()-started,location=await dialog.getByLabel('本机成品路径').inputValue(),r=(await items()).find(r=>r.localPath===location)
  assert.ok(r&&!before.has(r.id)&&r.duration>=15&&r.duration<=30)
  const exportSeeks=seeks.length,exportModelRequests=modelRequests.length
  assert.equal(exportModelRequests,0);assert.equal(exportSeeks,0)
  const ff=spawnSync(process.env.FFMPEG_PATH,['-hide_banner','-i',location,'-map','0:v:0','-map','0:a:0','-f','null','-'],{encoding:'utf8'});assert.equal(ff.status,0);assert.match(ff.stderr,/Video: h264/);assert.match(ff.stderr,/Audio: aac/)
  await dialog.getByRole('button',{name:'前往成品与归档'}).click()
  assert.equal(await p.locator('.topActions .exportAction,.topActions .privateCheck').count(),0)
  const card=p.locator(`.finishedCard video[src*="${r.id}"]`);await card.evaluate(async v=>{v.muted=true;await v.play();v.currentTime=5;v.pause()});await p.waitForTimeout(400)
  const publicOnly=(await items()).every(x=>x.id===r.id)
  if(publicOnly)await p.screenshot({path:join(out,'public-review-archive.png')})
  else await card.locator('..').screenshot({path:join(out,'public-review-archive.png')})
  await p.getByRole('button',{name:/^评估报告/}).click();await p.locator('.historyCard').waitFor()
  const result={id,reuse,pose,totalMs,uploadMs,seconds:r.duration,bytes:r.size,modelRequests:exportModelRequests,browserSeeks:exportSeeks,archived:true,restored:true}
  await writeFile(join(out,'reuse-benchmark.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result))
}finally{
  try{for(const r of await items())if(!before.has(r.id)&&r.sourceName===name&&r.createdAt>=id)assert.ok((await ctx.request.delete(`${root}/api/exports/${r.id}`,{headers:{Origin:root}})).ok())}
  finally{await browser.close()}
}
