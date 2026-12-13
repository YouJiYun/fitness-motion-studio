// node scripts/public-back-coverage.mjs <public fixture folder> <index-HASH.js>
// Serve the existing dist only. Read committed review props (no patched code, cached
// poses, synthetic repetitions or forced angles); preserve unavailable values as null.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import {preview} from 'vite'
import {chromium} from 'playwright-core'

const [dir,bundle,only]=process.argv.slice(2)
assert.ok(dir&&/^index-[\w-]+\.js$/.test(bundle),'Supply the public fixture folder and expected dist JS fingerprint.')
const fixtures=[
  ['lift-probe.mp4','DVIDS Barbell Deadlift','传统硬拉','08f55f87f6f58af568dded5db2f50578b716b4d679a73be376fa44a1189f33d3'],
  ['public-air-squat.mp4','DVIDS Body Weight Squat','徒手深蹲','02d3fee6c8af14c0a27a14cf12a46c157f79bdaec487a0dda674cdbd28963956'],
]
assert.ok(!only||fixtures.some(([file])=>file===only),'Unknown public fixture.')
await mkdir('test-results',{recursive:true})
const run=await mkdtemp(resolve('test-results','public-coverage-')),scratch=join(run,'scratch')
await mkdir(scratch);Object.assign(process.env,{TEMP:scratch,TMP:scratch})
console.log('Coverage:',run)
const port=54194,origin=`http://127.0.0.1:${port}`,dist=resolve('dist')
let server,ctx
function readDisplayed(){
  const props=(selector,predicate)=>{
    const el=document.querySelector(selector),host=el?.[Object.keys(el).find(k=>k.startsWith('__reactFiber$'))]
    // Bailouts may share a host fiber between alternates: follow the committed
    // root's child pointers, not the host node's potentially stale return chain.
    let root=host;while(root?.return)root=root.return
    function find(n,match){
      for(;n;n=n.sibling){
        const next=predicate(n.memoizedProps)?n.memoizedProps:match
        if(n.stateNode===el)return next
        const hit=find(n.child,next);if(hit)return hit
      }
    }
    const active=find(root?.stateNode?.current,null);if(active)return active
    throw Error('Cannot read displayed review: '+selector)
  }
  const p=props('.signals',x=>x?.frames&&Array.isArray(x.alerts)), b=props('.backTrace',x=>x?.back?.observations).back
  const frames=p.frames.map(f=>({t:f.t,people:f.people,trunk:f.values.trunk,knee:f.values.knee,hip:f.values.hip,
    angle:f.backAngle??null,calibrated:f.spineCalibrated??false,quality:f.quality}))
  return {status:b.status,frames,base:b.base,observations:b.observations,rows:b.rows.map(({t,standing,lean})=>({t,standing,lean})),
    turns:p.reps.map(r=>r.turn),alerts:p.alerts.map(({code,start,end,peak})=>({code,start,end,peak})),settings:p.settings}
}
try{
  server=await preview({configFile:false,root:run,publicDir:false,build:{outDir:dist},logLevel:'error',preview:{host:'127.0.0.1',port,strictPort:true}})
  for(const [file,title,exercise,sha] of fixtures){
    if(only&&only!==file)continue
    const bytes=await readFile(join(dir,file));assert.equal(createHash('sha256').update(bytes).digest('hex'),sha)
    ctx=await chromium.launchPersistentContext(join(scratch,file+'-profile'),{executablePath:process.env.CHROMIUM_PATH||'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
      headless:true,serviceWorkers:'block',viewport:{width:1440,height:940},args:['--enable-unsafe-swiftshader','--disable-background-networking']})
    await ctx.route('**/*',r=>!/^https?:/.test(r.request().url())||new URL(r.request().url()).origin===origin?r.continue():r.abort())
    const page=ctx.pages()[0],btn=n=>page.getByRole('button',{name:n,exact:true})
    await page.goto(origin);assert.equal(await page.locator('script[type=module][src]').getAttribute('src'),'/assets/'+bundle)
    await page.locator('.rail .privateCheck input').check();await page.locator('input[type=file]').setInputFiles({name:title+'.mp4',mimeType:'video/mp4',buffer:bytes})
    await page.locator('.decodeChip').waitFor();await page.getByRole('tab',{name:'设置与精细'}).click()
    await btn(exercise).click();await btn('侧面').click();await btn('开始分析').click()
    await page.locator('.signals').waitFor({timeout:360000});await page.locator('.progress').waitFor({state:'hidden'})
    let data=await page.evaluate(readDisplayed)
    if(data.frames.some(f=>f.trunk!=null)){
      await page.locator('.backTrace button').click()
      await page.locator('.backTrace small').filter({hasText:/背侧轮廓仅在本次使用|轮廓核对未完成/}).waitFor({timeout:180000})
      data=await page.evaluate(readDisplayed);assert.equal(data.status,'背侧轮廓仅在本次使用',data.status)
    }
    assert.ok(data.frames.length);assert.equal(data.settings.view,'side')
    const visible=data.frames.filter(f=>f.people===1&&f.trunk!=null)
    const coverage=arr=>({eligible:arr.length,measured:arr.filter(f=>f.calibrated&&Number.isFinite(f.angle)).length})
    const nearest=t=>{const f=data.frames.reduce((a,b)=>Math.abs(a.t-t)<=Math.abs(b.t-t)?a:b);return Math.abs(f.t-t)<=.12?f:null}
    // Observed low-position frames in this exact 30000/1001 fps public squat clip.
    // Reference times only: never substitute hand-marked reps for measured angles.
    const observedBottoms=exercise==='徒手深蹲'?[540,630,720,810,900].map(n=>({frame:n,t:n*1001/30000,nearby:nearest(n*1001/30000)})):[]
    const quality={}
    for(const f of data.frames)quality[f.quality]=(quality[f.quality]??0)+1
    const summary={bundle,sourceSHA256:sha,file,samples:data.frames.length,singlePerson:data.frames.filter(f=>f.people===1).length,
      visibleTrunk:visible.length,trunkRange:visible.length?[Math.min(...visible.map(f=>f.trunk)),Math.max(...visible.map(f=>f.trunk))]:null,
      lean18:coverage(visible.filter(f=>f.trunk>=18)),lean40:coverage(visible.filter(f=>f.trunk>=40)),
      turns:data.turns.map(t=>({t,nearby:nearest(t)})),observedBottoms,quality,rawContours:null,filtered:data.rows.length,standing:data.rows.filter(r=>r.standing).length,
      baseline:data.base,alertCount:data.alerts.length,backAlerts:data.alerts.filter(a=>/^back-(15|20)/.test(a.code)).length}
    const stem=file.replace('.mp4','');await writeFile(join(run,stem+'.json'),JSON.stringify({summary,...data},null,2))
    await writeFile(join(run,stem+'.csv'),'seconds,people,trunk_deg,knee_deg,hip_deg,back_deg,calibrated\n'+data.frames.map(f=>[f.t,f.people,f.trunk,f.knee,f.hip,f.angle,f.calibrated].join(',')).join('\n')+'\n')
    console.log(JSON.stringify(summary));await ctx.close();ctx=null
  }
}finally{await ctx?.close();await server?.close();await rm(scratch,{recursive:true,force:true,maxRetries:5,retryDelay:200})}
