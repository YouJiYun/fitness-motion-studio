// Real main application only. Supply an authorized public H.264/AAC motion clip and FFmpeg.
import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {readFile,writeFile,mkdir,mkdtemp,stat,rmdir} from 'node:fs/promises'
import {homedir} from 'node:os'
import {basename,join,dirname,resolve} from 'node:path'
import {createHash} from 'node:crypto'
import {spawnSync} from 'node:child_process'
const [clip,out='test-results/export-library-real']=process.argv.slice(2)
if(!clip||!process.env.FFMPEG_PATH)throw Error('Provide a licensed motion video with audio and FFMPEG_PATH.')
const root='http://127.0.0.1:5187',custom=await mkdtemp(join(homedir(),'Videos','hengdong-library-')),ff=process.env.FFMPEG_PATH
await mkdir(out,{recursive:true})
const browser=await chromium.launch({channel:'msedge',args:['--enable-unsafe-swiftshader','--autoplay-policy=no-user-gesture-required']})
const ctx=await browser.newContext({acceptDownloads:true,viewport:{width:1440,height:900},serviceWorkers:'block'}),p=await ctx.newPage();p.setDefaultTimeout(20000)
// Isolate OS clipboard/dialog side effects. Everything after picking the handle uses the real browser filesystem.
await ctx.addInitScript(()=>{Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.qaClipboard=text}}});window.showSaveFilePicker=async({suggestedName})=>(await navigator.storage.getDirectory()).getFileHandle(suggestedName,{create:true})})
await ctx.route('**/*',r=>!/^https?:/.test(r.request().url())||new URL(r.request().url()).origin===root?r.continue():r.abort())
const button=(name,scope=p)=>scope.getByRole('button',{name,exact:true}),dialog=p.getByRole('dialog',{name:'导出分析视频'}),goLibrary=()=>p.getByRole('button',{name:/^成品与归档/}).first().click()
const list=()=>p.evaluate(async()=>(await(await fetch('/api/exports')).json()).items),config=()=>p.evaluate(async()=>(await(await fetch('/api/export-config')).json()).directory)
const browserList=()=>p.evaluate(async()=>{const req=r=>new Promise((y,n)=>{r.onsuccess=()=>y(r.result);r.onerror=()=>n(r.error)});const d=await req(indexedDB.open('hengdong.device.videos',1));const items=await req(d.transaction('data').objectStore('data').getAll(IDBKeyRange.bound(['export-meta',''],['export-meta',[]])));d.close();return items})
const openExport=async()=>{await button('导出复盘视频').click();await dialog.waitFor()}
const generate=async fmt=>{await dialog.getByLabel('画幅').selectOption(fmt);await button('生成分析视频',dialog).click();await dialog.locator('a[download]').waitFor({timeout:180000});await p.waitForFunction(()=>document.querySelector('.exportPreview')?.readyState>=2)}
async function setDirectory(path){await button('更改目录…',dialog).click();await dialog.getByLabel('新的本机文件夹').fill(path);const pending=p.waitForResponse(r=>r.url()===root+'/api/export-config'&&r.request().method()==='POST');await button('应用保存路径',dialog).click();const res=await pending;assert.ok(res.ok(),await res.text());await p.waitForFunction(v=>document.querySelector('.exportModal [aria-label="当前导出保存路径"]')?.value===v,path)}
function streams(path){const r=spawnSync(ff,['-hide_banner','-i',path,'-map','0:v:0','-map','0:a:0','-f','null','-'],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);assert.match(r.stderr,/Video: h264/);assert.match(r.stderr,/Audio: aac/);const count=Number(r.stderr.match(/frame=\s*(\d+).*Lsize=/)?.[1]);assert.ok(count>0);return {count}}
const verified=[],ownedIds=new Set()
let original
try{
 await p.goto(root);const before=await list();original=await config()
 const name=`DVIDS公开硬拉-${Date.now().toString(36)}.mp4`
 await p.locator('input[type=file]').setInputFiles({name,mimeType:'video/mp4',buffer:await readFile(clip)})
 await button('传统硬拉').click();await button('开始分析').click()
 await p.locator('.videoCard .signals').waitFor({timeout:120000})
 const duration=await p.locator('.stage video').evaluate(e=>e.duration)
 await openExport()
 async function checkDisk(fmt,dir){
   await generate(fmt);const location=await dialog.getByLabel('本机成品路径').inputValue(),items=await list(),r=items.find(r=>r.localPath===location)
   assert.ok(r&&r.sourceName===name&&r.layout===fmt);ownedIds.add(r.id)
   assert.ok(resolve(location).startsWith(resolve(dir)+'\\'));const bytes=await readFile(location);assert.equal(bytes.length,r.size)
   const actual=streams(location);assert.equal(actual.count,Math.ceil(duration*30-1e-8))
   const preview=await dialog.locator('video').evaluate(e=>[e.videoWidth,e.videoHeight,e.duration]);assert.deepEqual(preview.slice(0,2),fmt==='portrait'?[720,1280]:[1280,720]);assert.ok(Math.abs(preview[2]-duration)<.06)
   await button('前往成品与归档',dialog).click();await p.reload();await goLibrary()
   const card=p.locator('.finishedCard').filter({has:p.locator(`video[src*="${r.id}"]`)});await card.waitFor()
   await card.locator('video').evaluate(async e=>{e.muted=true;await e.play()});await p.waitForTimeout(140);await card.locator('video').evaluate(e=>e.pause())
   const range=await p.evaluate(async id=>{const r=await fetch(`/api/exports/${id}/file`,{headers:{Range:'bytes=0-63'}});return [r.status,r.headers.get('content-range'),(await r.arrayBuffer()).byteLength]},r.id)
   assert.deepEqual(range,[206,`bytes 0-63/${r.size}`,64]);const link=card.getByRole('link',{name:/^下载/});assert.match(await link.getAttribute('href'),/download=1$/)
   const wait=p.waitForEvent('download');await link.click();const dl=await wait,downloaded=await readFile(await dl.path());assert.equal(createHash('sha256').update(downloaded).digest('hex'),createHash('sha256').update(bytes).digest('hex'))
   verified.push({id:r.id,format:fmt,path:location,bytes:r.size,frames:actual.count,width:preview[0],height:preview[1],duration:preview[2],range})
   return {r,card}
 }
 const horizontal=await checkDisk('landscape',original)
 const priorSample=before.find(r=>r.id===process.env.QA_RETAIN_ID)
 let retained=horizontal.r
 if(priorSample){
   assert.ok(priorSample.sourceName.startsWith('DVIDS公开硬拉-'))
   retained=priorSample;ownedIds.add(priorSample.id)
   await horizontal.card.locator('button.removeExport').click();await button('确认删除',horizontal.card).click();await horizontal.card.waitFor({state:'detached'})
 }
 await button(name).click();await openExport();await setDirectory(custom);await button('关闭导出',dialog).click()
 await p.reload();assert.equal(await config(),custom);await button(name).click();await openExport()
 const vertical=await checkDisk('portrait',custom)
 assert.ok((await list()).some(x=>x.id===retained.id),'old folder still in catalog')
 await button('复制本机路径',vertical.card).click();assert.equal(await p.evaluate(()=>window.qaClipboard),vertical.r.localPath)
 await vertical.card.locator('.linkDisclosure summary').click();await button('复制下载链接',vertical.card).click();assert.equal(await p.evaluate(()=>window.qaClipboard),`${root}/api/exports/${vertical.r.id}/file?download=1`)
 await button('另存为…',vertical.card).click();await vertical.card.getByRole('status').filter({hasText:'已另存为'}).waitFor()
 assert.equal(await p.evaluate(async(name)=>(await(await(await navigator.storage.getDirectory()).getFileHandle(name)).getFile()).size,basename(vertical.r.localPath)),vertical.r.size)
 if((await list()).every(x=>ownedIds.has(x.id)))await p.screenshot({path:join(out,'public-export-shelf.png'),fullPage:true})
 else await vertical.card.screenshot({path:join(out,'public-export-shelf.png')})
 await vertical.card.locator('button.removeExport').click();await button('取消',vertical.card).click();assert.ok((await stat(vertical.r.localPath)).size>0)
 await vertical.card.locator('button.removeExport').click();await button('确认删除',vertical.card).click();await vertical.card.waitFor({state:'detached'})
 await assert.rejects(stat(vertical.r.localPath),e=>e.code==='ENOENT');assert.ok(!(await list()).some(x=>x.id===vertical.r.id))
 assert.equal((await p.request.get(`${root}/api/exports/${vertical.r.id}/file`)).status(),404)
 await p.reload();await goLibrary();await p.locator(`.finishedCard video[src*="${retained.id}"]`).waitFor()
 await button(name).click();await openExport();await setDirectory(original);await button('关闭导出',dialog).click()
 const priorDisk=(await list()).map(r=>r.id).sort(),priorOffline=(await browserList()).length
 await button(name).click();await p.locator('.rail .privateCheck input').check();await openExport();await generate('landscape')
 assert.equal(await dialog.getByLabel('本机成品路径').count(),0)
 assert.deepEqual((await list()).map(r=>r.id).sort(),priorDisk);assert.equal((await browserList()).length,priorOffline)
 await button('关闭导出',dialog).click();await p.locator('.rail .privateCheck input').uncheck()
 await ctx.route('**/api/media-capabilities',r=>r.fulfill({status:404,body:'unavailable'}))
 await openExport();await generate('portrait');await button('前往成品与归档',dialog).click();await p.reload();await goLibrary()
 const local=(await browserList()).find(r=>r.sourceName===name);assert.ok(local)
 const localCard=p.locator('.finishedCard').filter({has:p.locator('video[src^="blob:"]')})
 await localCard.locator('video').evaluate(async e=>{e.muted=true;await e.play();e.pause()})
 await localCard.locator('button.removeExport').click();await button('确认删除',localCard).click();await localCard.waitFor({state:'detached'})
 assert.equal((await browserList()).length,priorOffline);assert.deepEqual((await list()).map(r=>r.id).sort(),priorDisk)
 console.log(JSON.stringify({verified,configuredDirectory:original,customDirectory:custom,privacyNoWrite:true,offlineRestored:true,retained:retained.localPath,existingEntriesUntouched:before.every(x=>priorDisk.includes(x.id))},null,2))
 await writeFile(join(out,'export-shelf-audit.json'),JSON.stringify({verified,retained:retained.localPath,privateNoWrite:true,offlineRestored:true,clipboardAndPickedHandleVerified:true},null,2))
}finally{
 if(original&&await config().catch(()=>null)===custom){await p.evaluate(async(directory)=>{const r=await fetch('/api/export-config',{method:'POST',headers:{'Content-Type':'application/json','X-Motion-User-Action':'1'},body:JSON.stringify({directory})});if(!r.ok)throw Error('Failed to restore QA folder setting')},original)}
 await browser.close();await rmdir(custom).catch(e=>{if(e.code!=='ENOTEMPTY')throw e})
}
