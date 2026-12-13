// Local audit only. Pass a compatible clip, a saved review.json.gz, then evidence times.
import {chromium} from 'playwright-core'
import {gunzipSync} from 'node:zlib'
import {readFile} from 'node:fs/promises'
import {chooseSide,measure,rejectSpikes} from '../src/engine.ts'
import {reconstruct} from '../src/occlusion.ts'
import {withTrunk,backAt} from '../src/trunk.ts'
import {neutral} from '../src/spine.ts'
const [clip,state,...times]=process.argv.slice(2)
const browser=await chromium.launch({channel:'msedge',args:['--disable-background-networking','--enable-unsafe-swiftshader']})
try{
 const p=await browser.newPage({serviceWorkers:'block'})
 await p.route('**/*',r=>!/^https?:/.test(r.request().url())||r.request().method()==='GET'&&r.request().url().startsWith('http://127.0.0.1:5187/')?r.continue():r.abort())
 await p.goto('http://127.0.0.1:5187')
 await p.evaluate(()=>{const i=document.createElement('input');i.id='audit-input';i.type='file';i.multiple=true;document.body.append(i)})
 await p.locator('#audit-input').setInputFiles([clip,state])
 await p.evaluate(async()=>{
  const [v,j]=document.querySelector('#audit-input').files,{samples,...rest}=await new Response(j.stream().pipeThrough(new DecompressionStream('gzip'))).json()
  const req=r=>new Promise((ok,no)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)}),db=await req(indexedDB.open('hengdong.device.videos',1))
  await new Promise((ok,no)=>{const t=db.transaction(['data','meta'],'readwrite'),d=t.objectStore('data');t.objectStore('meta').put({id:'local-proof',name:'local-proof',size:v.size,type:'video/mp4',date:rest.updated});d.put(v,'local-proof');d.put(samples,['pose-observations','local-proof']);d.put(rest,['review-state','local-proof']);t.oncomplete=ok;t.onerror=no})
  db.close();window.dispatchEvent(new Event('shelf-changed'))
 })
 await p.getByRole('button',{name:'local-proof',exact:true}).click()
 const panel=p.locator('.backTrace').first(),v=p.locator('.stage video')
 await panel.locator('button').click();await v.evaluate((e,t)=>e.currentTime=t,+times[0])
 const end=Date.now()+100000
 while(Date.now()<end){await p.waitForTimeout(3000);const status=await panel.innerText();if(status.includes('已缓存'))break;if(status.includes('未完成'))throw Error(status)}
 console.log('scan:',await panel.innerText())
 for(const t of times){await v.evaluate((e,s)=>e.currentTime=s,+t);await p.waitForTimeout(900);console.log(t,await panel.innerText(),await p.locator('.sigValues').first().innerText(),await p.locator('.stage [data-joint]').evaluateAll(ns=>ns.map(n=>+n.dataset.joint).filter(i=>i>=27)))}
 const result=await p.evaluate(async()=>{const req=r=>new Promise(ok=>r.onsuccess=()=>ok(r.result)),db=await req(indexedDB.open('hengdong.device.videos',1)),r=await req(db.transaction('data').objectStore('data').get(['spine-contour-v1','local-proof']));db.close();if(!r)return null;const neutral=r.filter(v=>v.lean<18).map(v=>v.ratio).sort((a,b)=>a-b);return {total:r.length,baseline:neutral[Math.floor(neutral.length/2)]}})
 console.log(result);if(!result?.total)throw Error('Missing persisted curves')
 const curves=await p.evaluate(async()=>{const req=r=>new Promise(ok=>r.onsuccess=()=>ok(r.result));const d=await req(indexedDB.open('hengdong.device.videos',1));const rows=await req(d.transaction('data').objectStore('data').get(['spine-contour-v1','local-proof']));d.close();return rows})
 const raw=JSON.parse(gunzipSync(await readFile(state))),side=chooseSide(raw.samples),[w,h]=await v.evaluate(e=>[e.videoWidth,e.videoHeight]),base=neutral(curves)
 const fs=reconstruct(rejectSpikes(raw.samples),w,h,side,raw.settings.exercise).map(s=>withTrunk(measure(s,w,h,raw.settings.view,side),w,h,side,backAt(curves,s.t),base))
 console.log('Trunk',JSON.stringify({input:fs.length,inView:fs.filter(f=>f.interval!=null).length,chains:fs.filter(f=>f.spineNodes?.length===5).length,calibrated:fs.filter(f=>f.spineCalibrated).length,at:times.map(t=>{const f=fs.reduce((a,b)=>Math.abs(a.t-t)<=Math.abs(b.t-t)?a:b);return {t:f.t,hip:f.values.hip,back:f.backAngle}})}))
 console.log('Alerts',JSON.stringify(await p.locator('.alertPanel li').evaluateAll(ns=>ns.map(n=>[n.querySelector('strong')?.textContent,n.querySelector('button')?.textContent,n.querySelector('p')?.textContent]))))
 const event=p.locator('.alertPanel li button').first();if(await event.count()){await event.click();await p.waitForTimeout(120);console.log('HUD',await p.locator('.alertHud').innerText(),'rate',await v.evaluate(e=>e.playbackRate))}
 await p.waitForFunction(()=>!/等待核对|正在本机核对端面/.test(document.querySelector('.speedScale')?.parentElement.textContent??''),null,{timeout:160000})
 console.log('Bar',await p.locator('.speedScale').evaluate(e=>e.parentElement.textContent))
}finally{await browser.close()}
