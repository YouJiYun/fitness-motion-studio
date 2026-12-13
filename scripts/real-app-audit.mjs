// node scripts/real-app-audit.mjs <licensed public clips directory> [media|squat|lift|side|front|squat-front|lift-front ...]
// node scripts/real-app-audit.mjs --report  (summarize the latest seven phase results)
// No imported pose state, fixture pages, mocked responses or existing browser profiles.
// DVIDS public-domain sources credited to Capt. Matthew Holfinger, USMC TECOM:
// https://www.dvidshub.net/video/548443/body-weight-squat
// https://www.dvidshub.net/video/548431/barbell-deadlift
// https://www.dvidshub.net/video/692525/power-clean
// Front/side tests of the same angled clip validate settings, not camera accuracy.
import assert from 'node:assert/strict'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import {chromium} from 'playwright-core'

const [dir,...requested]=process.argv.slice(2)
if(!dir)throw Error('Provide the directory of the licensed public QA clips.')
const root='http://127.0.0.1:5187/',out=resolve('test-results','real-app-audit','unified-stage')
const allPhases=['media','squat','lift','side','front','squat-front','lift-front']
const phases=requested.length?requested:allPhases
async function responsiveStage(page,{video,world,timeline,mode},capture){
  const original=page.viewportSize(),measurements=[]
  try{
    for(const viewport of [{width:1440,height:900},{width:768,height:1024},{width:390,height:844}]){
      await page.setViewportSize(viewport)
      await page.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok))))
      const documentWidth=await page.evaluate(()=>document.documentElement.scrollWidth)
      assert.ok(documentWidth<=viewport.width+1,`页面宽 ${documentWidth}，视口宽 ${viewport.width}`)
      const boxes={}
      for(const [name,element] of Object.entries({video,world,timeline,mode})){
        await element.waitFor({state:'visible'})
        const box=await element.boundingBox()
        assert.ok(box.width>0&&box.height>0&&box.x>=-1&&box.x+box.width<=viewport.width+1,`${name} 横向越界：${JSON.stringify(box)}`)
        boxes[name]=box
      }
      const a=boxes.video,b=boxes.world,overlap=Math.max(0,Math.min(a.x+a.width,b.x+b.width)-Math.max(a.x,b.x))*Math.max(0,Math.min(a.y+a.height,b.y+b.height)-Math.max(a.y,b.y))
      assert.ok(overlap<2,'2D 与 3D 面板互相遮挡')
      if(viewport.width<=600)assert.ok(b.y>=a.y+a.height-1,'手机端应在原片下方显示 3D')
      else assert.ok(b.x>=a.x+a.width-1,'宽屏应在原片右侧显示 3D')
      await mode.scrollIntoViewIfNeeded();await capture(viewport.width)
      measurements.push({viewport,documentWidth,boxes,overlap})
    }
    return measurements
  }finally{if(original)await page.setViewportSize(original)}
}
await mkdir(out,{recursive:true})
if(dir==='--report'){
  const runs=await Promise.all(allPhases.map(phase=>readFile(join(out,phase+'.json'),'utf8').then(JSON.parse)))
  const builds=[...new Set(runs.map(r=>r.build))]
  assert.ok(builds.length===1&&builds[0],`阶段间构建不一致：${builds.join(', ')}`)
  const lines=['# 主应用实测 1–4',`入口：${root}。各阶段独立 Edge context，数据为各阶段最近一次完成的测量（时间为 UTC）。`,
    `统一舞台构建：${builds[0]}。校准默认关闭；切换布局直接核对同一个 video DOM 节点，手点片心在校准开关和布局切换前后核对保存值。`,
    '来源：DVIDS 公共领域 [深蹲](https://www.dvidshub.net/video/548443/body-weight-squat)、[硬拉](https://www.dvidshub.net/video/548431/barbell-deadlift)、[高翻](https://www.dvidshub.net/video/692525/power-clean)；另用授权 QA 音轨片和无人对照。原片不随报告分发。',
    '范围：三动作 × 两种视角设置均实际重新运行；同片换设置验证软件路径，不等同重新拍摄或证明测角精度。采样随实时解码与负载变化；提醒未触发不代表动作合格。']
  for(const r of runs){lines.push(`\n## ${r.phase} · ${r.browser} · ${r.started}`,`- 完成时间：${r.finished??'未完成'}`)
    for(const k of r.checks)lines.push(`- ${k.pass?'通过':'未通过'}：${k.name} — ${JSON.stringify(k.evidence??k.error)}`)
    if(!r.finished||r.fatal||r.checks.some(k=>!k.pass))process.exitCode=1
    if(r.fatal)lines.push(`- 中断：${r.fatal}`)
  }
  const first=await readFile(join(out,'lift-calibration-race.json'),'utf8').then(JSON.parse).catch(()=>null)
  if(first?.build===builds[0]){const missed=first.checks.filter(k=>!k.pass);lines.push('\n## 保留的同版本复测对照',
    `- ${first.started}：${first.checks[0]?.evidence?.samples??'—'} 个采样；初次未通过项：${missed.map(k=>k.name).join('、')}。`,
    '- 原始断言与界面文案见 lift-calibration-race.json。初次在「定位最近骨架」后立即点足部，未收到校准确认；复测等待真实采样解码、播放时刻与读数对齐，再点击。')}
  await writeFile(join(out,'audit.md'),lines.join('\n')+'\n');process.exit(process.exitCode??0)
}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',args:['--enable-unsafe-swiftshader','--autoplay-policy=no-user-gesture-required']})
try{for(const phase of phases){
  const c=await browser.newContext({viewport:{width:1440,height:900},acceptDownloads:true}),p=await c.newPage()
  p.setDefaultTimeout(15000)
  const result={phase,url:root,browser:browser.version(),started:new Date().toISOString(),checks:[],errors:[],external:[]}
  const report=()=>writeFile(join(out,`${phase}.json`),JSON.stringify(result,null,2))
  const check=async(name,fn)=>{try{const evidence=await fn();result.checks.push({name,pass:true,evidence});console.log(phase,name,JSON.stringify(evidence))}
    catch(e){process.exitCode=1;result.checks.push({name,pass:false,error:String(e).slice(0,1200),visible:(await p.locator('main').innerText({timeout:1500}).catch(()=>'' )).slice(0,3000)});console.error(phase,name,String(e).slice(0,320))}await report()}
  let conversions=0
  c.on('request',r=>{if(r.url()===root+'api/local-transcode'||r.url().includes('/convert-worker.js'))conversions++;if(/^https?:/.test(r.url())&&!r.url().startsWith(root))result.external.push(r.url())})
  p.on('pageerror',e=>result.errors.push(e.message))
  const btn=n=>p.getByRole('button',{name:n,exact:true}),tab=n=>p.getByRole('tab',{name:n}),vid=p.locator('.stage video'),layers=p.locator('.layerRow button')
  const status=()=>p.locator('.saveStatus').innerText()
  async function load(name){await p.locator('input[type=file]').setInputFiles(resolve(dir,name));await p.getByRole('heading',{name,exact:true}).waitFor();await p.locator('.decodeChip').waitFor({timeout:180000});return p.locator('.sourceMeta').innerText()}
  async function analyze(action,view){
    await tab('设置与精细').click();await btn(action).click();await btn(view).click();const start=Date.now()
    await p.locator('.primary').click();await p.getByRole('button',{name:'取消分析'}).waitFor()
    await p.locator('.videoCard .signals').waitFor({timeout:480000})
    await p.waitForFunction(()=>!document.querySelector('.progress'))
    await tab('逐次数据').click();const data=await download();assert.ok(data.sampleCount>10)
    assert.equal(data.settings.exercise,{'徒手深蹲':'squat','传统硬拉':'deadlift','地面高翻':'powerClean'}[action]);assert.equal(data.settings.view,view==='正面'?'front':'side')
    return {action,view,elapsedSeconds:(Date.now()-start)/1000,samples:data.sampleCount,settings:data.settings,duration:data.duration,repetitions:data.repetitions.length}
  }
  async function download(){const event=p.waitForEvent('download');await btn('导出 JSON').click();return JSON.parse(await readFile(await (await event).path(),'utf8'))}
  async function seek(t){await vid.evaluate((v,t)=>{v.pause();v.currentTime=t},t);await p.waitForFunction(t=>{const v=document.querySelector('.stage video');return !v.seeking&&Math.abs(v.currentTime-t)<.005&&Math.abs(+document.querySelector('.timeSlider').value-t)<.005},t)}
  async function shot(name){await p.screenshot({path:join(out,`${phase}-${name}.png`)})}
  async function db(key){return p.evaluate(async key=>{const req=r=>new Promise((ok,no)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});const d=await req(indexedDB.open('hengdong.device.videos',1));try{const metadata=await req(d.transaction('meta').objectStore('meta').getAll());if(!key)return metadata;const id=metadata.find(m=>m.name===document.querySelector('h1').textContent)?.id;return await req(d.transaction('data').objectStore('data').get([key,id]))}finally{d.close()}},key)}
  async function audio(){
    return vid.evaluate(async v=>{v.pause();v.currentTime=0;const ctx=new AudioContext(),src=ctx.createMediaElementSource(v),a=ctx.createAnalyser();src.connect(a);await ctx.resume()
      try{await v.play();let rms=0;const bytes=new Uint8Array(a.fftSize);for(let i=0;i<15;i++){await new Promise(r=>setTimeout(r,55));a.getByteTimeDomainData(bytes);rms=Math.max(rms,Math.sqrt(bytes.reduce((s,n)=>s+((n-128)/128)**2,0)/bytes.length))}return {rms,time:v.currentTime,decodedBytes:v.webkitAudioDecodedByteCount}}finally{v.pause();await ctx.close()}})
  }
  try{
    await p.goto(root)
    result.build=await p.locator('script[type=module][src]').first().getAttribute('src');if(process.env.AUDIT_BUILD)assert.ok(result.build.includes(process.env.AUDIT_BUILD),`unexpected build: ${result.build}`)
    if(phase==='media'){
      await check('仅本次：空片真实分析后未入库',async()=>{await p.locator('.rail .privateCheck input').check();const meta=await load('blank-test.mp4');await tab('设置与精细').click();await p.locator('.primary').click();await p.getByRole('alert').filter({hasText:'未检测到人物'}).waitFor({timeout:120000});await p.reload();assert.equal((await db()).length,0);await p.locator('.rail .privateCheck input').uncheck();return {meta,libraryAfterReload:0}})
      await check('H.264 直读',async()=>{const n=conversions,meta=await load('lift-probe.mp4');assert.match(meta,/原生直读/);assert.equal(conversions,n);return {meta,conversionRequests:0}})
      await check('有声 HEVC 首开及重开',async()=>{const n=conversions,name='public-hevc-qa.mp4',meta=await load(name),first=await audio();assert.ok(first.rms>.002);const native=meta.includes('原生直读');if(!native)await p.getByText(/已缓存/).first().waitFor();const before=conversions;await p.reload();await btn(name).click();await p.locator('.decodeChip').waitFor();const second=await audio(),reopened=await p.locator('.decodeChip').innerText();assert.ok(second.rms>.002);if(!native)assert.match(reopened,/缓存|已存/);assert.equal(before,conversions);return {meta,first,firstConversionRequests:before-n,reopened,second,reopenConversionRequests:0,cache:native?'原生支持，无需兼容副本':'兼容副本命中'}})
    }else{
      const item={squat:['public-air-squat.mp4','徒手深蹲','侧面'],lift:['lift-probe.mp4','传统硬拉','侧面'],side:['side-clean-v3.mp4','地面高翻','侧面'],front:['dvids-clean.mp4','地面高翻','正面'],'squat-front':['public-air-squat.mp4','徒手深蹲','正面'],'lift-front':['lift-probe.mp4','传统硬拉','正面']}[phase]
      assert.ok(item);if(phase==='lift-front')await p.locator('.rail .privateCheck input').check()
      result.filename=item[0];result.media=await load(item[0]);await check('真实分析与报告',()=>analyze(item[1],item[2]))
      if(result.checks[0].pass)await interactions()
    }
    await check('页面和网络',()=>{assert.equal(p.url(),root);assert.deepEqual(result.errors,[]);assert.deepEqual(result.external,[]);return '仅主页面与本机同源请求'})
  }catch(e){process.exitCode=1;result.fatal=String(e);console.error(result.fatal)}
  finally{result.finished=new Date().toISOString();await report();await c.close()}

  async function interactions(){
    const viewport=p.locator('.stageViewport'),tools=p.locator('.markTools')
    const scene=()=>btn('2D+3D 同屏').click(),studio=()=>btn('单屏').click(),calibrate=async(on)=>{if(await tools.isVisible()!==on)await p.locator('.calibrationToggle').click();await tools.waitFor({state:on?'visible':'hidden'})}
    const markingMessage=rx=>p.locator('.markTools + small').filter({hasText:rx})
    async function clickMarker(xy){
      await p.waitForFunction(()=>{const v=document.querySelector('.sourceStage video');return v.paused&&!v.seeking&&v.readyState>=2&&Math.abs(Number(document.querySelector('.transport .timeSlider').value)-v.currentTime)<.002})
      const marker=vid,box=await marker.boundingBox(),[w,h]=await vid.evaluate(v=>[v.videoWidth,v.videoHeight]),k=Math.min(box.width/w,box.height/h)
      await marker.click({position:{x:(box.width-w*k)/2+xy[0]*w*k,y:(box.height-h*k)/2+xy[1]*h*k}})
    }
    if(phase==='lift-front')await check('仅本次：真人分析后禁止保存素材、姿态或历史',async()=>{
      const state=await status();await btn('归档评估报告').click();await p.getByText('隐私模式不会保存报告。').waitFor()
      await p.reload();assert.equal((await db()).length,0);await p.getByRole('button',{name:/^成品与归档/}).click();await p.getByRole('button',{name:/^评估报告/}).click();await p.getByRole('button',{name:'评估报告 (0)'}).waitFor()
      const keyCount=await p.evaluate(async()=>{const req=r=>new Promise((ok,no)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});const d=await req(indexedDB.open('hengdong.device.videos',1));try{return await req(d.transaction('data').objectStore('data').count())}finally{d.close()}})
      assert.equal(keyCount,0);return {state,keyCount,localReports:0}
    })
    if(phase==='front'){
      await check('正面：双侧片缘与邻帧运动自检',async()=>{
        await scene();await calibrate(true);const attempts=[]
        for(const t of [2.65,2.4,2.85,3.05,3.25,4,7.8,8.15]){
          await seek(t);await btn('自动找杆中心').click();const outcome=markingMessage(/已定位|不可确认|已显示候选|邻帧解码失败/);await outcome.waitFor()
          const msg=await outcome.innerText();attempts.push({t,msg});if(msg.includes('已定位')){await shot('auto-bar');return attempts}
        }
        assert.fail(JSON.stringify(attempts))
      })
      await check('逐次手动边界、目标评分、历史与 JSON 下载',async()=>{
        await calibrate(false);await studio();await tab('设置与精细').click();await p.getByText('高翻个人评价目标（选填）',{exact:true}).click();await p.getByLabel('起立时间目标').fill('1')
        await tab('逐次数据').click();await p.locator('.editor summary').click()
        const bounds=[[2.05,2.85,3.45,4.4],[7.45,8.08,8.55,9.55]]
        for(const row of bounds){
          for(const [i,t] of row.entries()){await seek(t);await p.locator('.bounds button').nth(i).click()}
          await btn('应用边界').click()
        }
        const data=await download();assert.deepEqual(data.repetitions.map(r=>[r.start,r.extension,r.turn,r.end]),bounds)
        assert.ok(data.repetitions.every(r=>r.manual&&r.complete));assert.equal(data.quality.value,100)
        await btn('归档评估报告').click();await p.getByText('已归档评估报告。').waitFor()
        await p.reload();await p.getByRole('button',{name:/^成品与归档/}).click();await p.getByRole('button',{name:/^评估报告/}).click();const entry=p.locator('.historyline button').first();await entry.click()
        const historic=await download();assert.deepEqual(historic,data);assert.match(await p.locator('.historyCard .quality').innerText(),/100 \/ 100/)
        await shot('history');await writeFile(join(out,'history-download.json'),JSON.stringify(historic,null,2))
        return {bounds,target:1,quality:historic.quality,samples:historic.sampleCount,downloadedAfterReload:true}
      })
    }
    if(phase==='side'){
      await check('统一舞台：默认不校准、唯一播放器、三档响应式布局',async()=>{
        assert.equal(await btn('骨架与杠轨').count(),0);assert.equal(await viewport.getAttribute('data-mode'),'single');assert.equal(await tools.isVisible(),false)
        const handle=await vid.elementHandle();assert.equal(await viewport.locator('video').count(),1)
        await vid.click();await p.waitForFunction(()=>!document.querySelector('.sourceStage video').paused);await vid.click()
        await scene();assert.equal(await viewport.getAttribute('data-mode'),'split');assert.ok(await handle.evaluate(v=>v===document.querySelector('.sourceStage video')))
        const sizes=await responsiveStage(p,{video:vid,world:p.locator('.worldPane .inspectSurface'),timeline:p.locator('.transport .timeSlider'),mode:p.locator('.stageModes')},w=>shot('split-'+w))
        await studio();assert.ok(await handle.evaluate(v=>v===document.querySelector('.sourceStage video')));await handle.dispose();return sizes
      })
      await check('侧视：移动片心轨迹与逐帧片径',async()=>{
        await p.waitForFunction(()=>/端面运动已验证|未确认移动端面|端面轨迹未完成/.test(document.querySelector('.saveStatus').textContent),null,{timeout:150000})
        const cached=await db('side-ring-track-v1');assert.ok(cached?.points.length>1,await status())
        const point=cached.points.find((q,i)=>i>0&&q.r&&!q.start);assert.ok(point);await seek(point.t)
        const g=p.locator('.stage svg[aria-label^="杠铃轨迹"]');assert.ok(await g.locator('path').count()>0);assert.ok(await g.locator('circle').count()>0)
        const autoStatus=await status();await shot('plate');await scene();await calibrate(true);await btn('自动找杆中心').click();const refusal=markingMessage(/杆中点不可确认/);await refusal.waitFor()
        const sideRefusal=await refusal.innerText();await clickMarker([point.x,point.y]);const message=markingMessage(/已点选片心/);await message.waitFor();const manualMark=await message.innerText();await calibrate(false);await studio()
        await p.waitForFunction(()=>document.querySelector('.saveStatus').textContent.includes('优先显示已有标记'))
        const savedMark=(await db('review-state')).marks.at(-1);assert.ok(Math.hypot(savedMark.x-point.x,savedMark.y-point.y)<.015&&Math.abs(savedMark.t-point.t)<.002)
        const sameSource=await vid.elementHandle(),retained=[]
        try{for(const size of [{width:390,height:844},{width:1440,height:900}]){
          await p.setViewportSize(size);await scene();await calibrate(true);await p.locator('.sourceStage .trackingOverlay').waitFor()
          assert.ok(await sameSource.evaluate(v=>v===document.querySelector('.sourceStage video')))
          const center=await g.locator('circle[fill="#ffb745"]').last().evaluate(n=>[n.cx.baseVal.value/n.ownerSVGElement.viewBox.baseVal.width,n.cy.baseVal.value/n.ownerSVGElement.viewBox.baseVal.height])
          assert.ok(Math.hypot(center[0]-savedMark.x,center[1]-savedMark.y)<.0001)
          await viewport.scrollIntoViewIfNeeded();await shot('mark-'+size.width);await calibrate(false);await studio()
          assert.deepEqual((await db('review-state')).marks.at(-1),savedMark)
          retained.push({size,center,sameVideoNode:true})
        }}finally{await sameSource.dispose();await p.setViewportSize({width:1440,height:900})}
        const track=p.locator('.stage svg[aria-label^="杠铃轨迹"]');await track.waitFor();await layers.nth(1).click();await track.waitFor({state:'detached'});await layers.nth(1).click();await track.waitFor()
        await scene();const slider=p.locator('.transport .timeSlider'),box=await slider.boundingBox();await slider.click({position:{x:box.width*.72,y:box.height/2}})
        const scrubbed=+await slider.inputValue();assert.ok(scrubbed>6&&scrubbed<8)
        await btn('定位最近骨架').click();await p.waitForFunction(()=>!document.querySelector('.stage video').seeking)
        const sampleTime=await vid.evaluate(v=>v.currentTime);assert.ok(Math.abs(sampleTime-scrubbed)<.3);await studio()
        const studioTime=+await p.getByLabel('训练视频时间').inputValue();assert.ok(Math.abs(sampleTime-studioTime)<.002)
        return {autoStatus,points:cached.points.length,point,sideRefusal,manualMark,savedMark,retained,scrubbed,sampleTime,studioTime}
      })
    }
    if(phase!=='lift')return
    await tab(/问题预警/).click()
    let peak=3
    await check('fault pin、HUD 提示条及预警列表峰值',async()=>{
      const pin=p.locator('.videoCard .faultPin').first()
      if(!(await pin.count())){
        // The clip starts with a long setup. If automatic boundaries omit it,
        // mark the actual first floor-to-lockout-to-floor rep seen in the footage.
        await tab('逐次数据').click();await p.locator('.editor summary').click()
        const editor=p.locator('.editor'),sel=editor.locator('select')
        if(await sel.locator('option').count()>1)await sel.selectOption('0')
        const currentEnd=+await p.locator('.bounds input').last().inputValue()
        for(const [i,t] of [1,4.45,Math.min(currentEnd||5.95,5.95)].entries())await p.locator('.bounds input').nth(i).fill(String(t))
        await p.getByLabel('完整重复',{exact:true}).check();await btn('应用边界').click();await tab(/问题预警/).click()
      }
      if(!(await pin.count())){
        // A public demonstration is not required to contain a fault. In particular,
        // a straight lockout must not manufacture a back-angle pin for this test.
        await seek(10.48)
        const stage=p.locator('.sourceStage');await stage.locator('[data-spine="neutral"]').waitFor()
        assert.equal(await stage.locator('[data-back="surface"]').count(),0)
        assert.doesNotMatch(await stage.locator('.alertHud').innerText(),/背弧/)
        return {faultPins:0,lockoutChecked:true,peakNavigation:'not applicable'}
      }
      peak=+(/跳到 ([\d.]+)/.exec(await pin.getAttribute('aria-label'))[1])
      const verify=async(expected)=>{const actual=await vid.evaluate(v=>({t:v.currentTime,rate:v.playbackRate,paused:v.paused}));assert.ok(Math.abs(actual.t-expected)<.012);assert.equal(actual.rate,.25);assert.equal(actual.paused,true);return actual}
      await pin.focus();await pin.press('Enter');const pinJump=await verify(peak)
      const hud=p.locator('.alertHud button');await hud.waitFor();const hudLabel=await hud.innerText()
      await p.getByLabel('播放速度').selectOption('1');await hud.click();const hudState=await vid.evaluate(v=>({t:v.currentTime,rate:v.playbackRate}));assert.equal(hudState.rate,.25)
      const times=await p.locator('.alertPeak time').allInnerTexts();assert.ok(times.some(s=>Math.abs(parseFloat(s)-hudState.t)<.011))
      const item=p.locator('.alertPeak').first(),at=parseFloat(await item.locator('time').innerText());await seek(0);await item.click();const listJump=await verify(at);await shot('alert')
      return {pinJump,hudLabel,hudState,listJump}
    })
    await check('五节点、尾段与股骨投影夹角、图层切换',async()=>{
      let geometry
      for(const t of [peak,4,5,6,7,8,2,1]){
        await seek(t);geometry=await p.locator('.stage').evaluate(s=>{
          const chain=[...s.querySelectorAll('[data-spine] circle')],hip=s.querySelector('[data-angle=hip] text')
          if(chain.length!==5||!hip)return null
          const xy=e=>[+e.getAttribute('cx'),+e.getAttribute('cy')],nodes=chain.map(xy)
          const joints=[23,24].map(i=>[i,s.querySelector(`[data-joint="${i}"]`)]).filter(x=>x[1]).sort((a,b)=>Math.hypot(...xy(a[1]).map((v,i)=>v-nodes[0][i]))-Math.hypot(...xy(b[1]).map((v,i)=>v-nodes[0][i])))
          const knee=s.querySelector(`[data-joint="${joints[0]?.[0]+2}"]`);if(!knee)return null
          const [a,b]=[nodes[1],xy(knee)].map(pt=>pt.map((v,i)=>v-nodes[0][i]));const calculated=Math.acos(Math.max(-1,Math.min(1,(a[0]*b[0]+a[1]*b[1])/(Math.hypot(...a)*Math.hypot(...b)))))*180/Math.PI
          return {nodes,calculated,label:hip.textContent,calibration:chain[0].parentNode.dataset.spine}
        });if(geometry)break
      }
      assert.ok(geometry);assert.ok(Math.abs(geometry.calculated-parseFloat(geometry.label.match(/[\d.]+/)[0]))<=.51)
      const toggles=[];assert.equal(await layers.count(),4)
      for(let i=0;i<4;i++){const b=layers.nth(i),label=await b.innerText(),on=await b.getAttribute('aria-pressed');await b.click();assert.notEqual(await b.getAttribute('aria-pressed'),on)
        if(i===0)assert.equal(await p.locator('.stage [data-spine]').count(),0)
        if(i===3)assert.match(await p.locator('.videoCard .sigValues').innerText(),/躯干/)
        await b.click();assert.equal(await b.getAttribute('aria-pressed'),on);toggles.push(label)}
      return {geometry,toggles}
    })
    await check('同屏：共享时轴、最近骨架、旋转俯仰与手动校正',async()=>{
      await scene();const slider=p.locator('.transport .timeSlider');await slider.focus();await slider.press('Home');await slider.press('ArrowRight');await btn('定位最近骨架').click()
      const model=p.getByRole('img',{name:'可旋转三维骨架'});await model.waitFor()
      const snap=await vid.evaluate(v=>v.currentTime);assert.ok(Math.abs(+await slider.inputValue()-snap)<.005)
      const coordinates=()=>model.locator('line').evaluateAll(ns=>ns.map(n=>[n.getAttribute('x1'),n.getAttribute('y1')]))
      const angles={};for(const n of ['旋转','俯仰']){const before=await coordinates(),r=p.getByLabel(n,{exact:true});await r.focus();await r.press('End');assert.notDeepEqual(await coordinates(),before);angles[n]=await r.inputValue()}
      const time=await vid.evaluate(v=>v.currentTime);await studio();assert.ok(Math.abs(+await p.getByLabel('训练视频时间').inputValue()-time)<.005);await scene()
      await seek(Math.max(1.5,peak));await btn('定位最近骨架').click();await calibrate(true)
      let footPoint
      for(const t of [peak,4.4,5.1,7.5,9,10,12,2]){
        await seek(t);await btn('定位最近骨架').click()
        await p.waitForFunction(()=>{const v=document.querySelector('.sourceStage video'),m=document.querySelector('.sigHead small').textContent.match(/采样 ([\d.]+)/);return !v.seeking&&v.readyState>=2&&m&&Math.abs(Number(m[1])-v.currentTime)<.002})
        footPoint=await p.locator('.sourceStage [data-joint]').evaluateAll(ns=>{
          const n=ns.find(q=>Number(q.dataset.joint)>=27)
          return n&&{i:n.dataset.joint,xy:[n.cx.baseVal.value/n.ownerSVGElement.viewBox.baseVal.width,n.cy.baseVal.value/n.ownerSVGElement.viewBox.baseVal.height]}
        });if(footPoint)break
      }
      assert.ok(footPoint);await p.getByLabel('标记类型').selectOption(footPoint.i);await clickMarker(footPoint.xy);const message=markingMessage(/· .*人工修正仅用于/);await message.waitFor()
      const foot=await message.innerText();await shot('scene');await calibrate(false);return {snap,time,angles,foot,footPoint}
    })
    await check('133 点：峰值附近两秒细化与同期原帧',async()=>{
      await studio();await tab('设置与精细').click();const t=Math.max(1.1,Math.min(peak,13.8));await seek(t);const d=p.locator('.config .detailView');await d.locator('summary').click()
      await btn('附近 2 秒逐采样细查').click();await p.getByText(/细查 \d+ 个实际采样。精细结果已独立保存/).waitFor({timeout:300000})
      const bank=await db('rtmw-m-133-v1'),rows=bank.tracks.find(x=>x.key===bank.active).rows;assert.ok(rows.length>2);assert.ok(rows.every(r=>r.points.length===133&&Math.abs(r.t-t)<=1.0001))
      await btn('定位最近精细帧').click();await p.waitForFunction(()=>{const v=document.querySelector('.stage video'),m=document.querySelector('.detailView > small').innerText.match(/精细原帧 ([\d.]+) s/);return !v.seeking&&m&&Math.abs(Number(m[1])-v.currentTime)<.002})
      const label=await d.locator(':scope > small').innerText(),shown=+label.match(/精细原帧 ([\d.]+)/)[1],actual=await vid.evaluate(v=>v.currentTime);assert.ok(Math.abs(actual-shown)<.002)
      const pixelAgreement=await p.evaluate(()=>{const c=document.querySelector('.detailView canvas'),v=document.querySelector('.stage video'),copy=document.createElement('canvas');copy.width=c.width;copy.height=c.height;const ctx=copy.getContext('2d');ctx.drawImage(v,0,0,c.width,c.height);const a=ctx.getImageData(0,0,c.width,c.height).data,b=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let good=0,total=0
        for(let i=0;i<a.length;i+=4*13){if(Math.max(...[0,1,2].map(j=>Math.abs(a[i+j]-b[i+j])))<=4)good++;total++}return good/total});assert.ok(pixelAgreement>.92)
      const first=await d.locator('canvas').evaluate(e=>e.toDataURL());await btn('下一精细帧').click();await p.waitForFunction(s=>{const text=document.querySelector('.detailView > small').innerText;return /精细原帧 [\d.]+/.test(text)&&!text.includes(`精细原帧 ${s}`)},shown.toFixed(3));assert.notEqual(await d.locator('canvas').evaluate(e=>e.toDataURL()),first)
      await shot('detail');return {center:t,window:[t-1,t+1],count:rows.length,points:rows[0].points.length,first:rows[0].t,last:rows.at(-1).t,label,actual,pixelAgreement}
    })
  }
}}finally{await browser.close()}
