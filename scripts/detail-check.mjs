// Pass a licensed motion clip with a short empty opening, and a screenshot path.
import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import path from 'node:path'
const [clip,screenshot]=process.argv.slice(2)
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',args:['--enable-unsafe-swiftshader']})
try{
 const p=await browser.newPage({viewport:{width:990,height:930}})
 const btn=name=>p.getByRole('button',{name,exact:true}),settings=p.getByRole('tab',{name:'设置与精细'}),detail=p.locator('.config .detailView'),v=p.locator('.sourceStage video')
 await p.goto('http://127.0.0.1:5187/');await p.locator('input[type=file]').setInputFiles(clip);await p.locator('.primary').click()
 await p.locator('.videoCard .signals').waitFor({timeout:90000});await settings.click();await detail.locator('summary').click();await btn('运行精细二维').click()
 await p.getByText('精细结果已独立保存。',{exact:false}).waitFor({timeout:120000})
 async function state(){return p.evaluate(async()=>{const req=r=>new Promise((ok,no)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});const db=await req(indexedDB.open('hengdong.device.videos',1));const [id]=await req(db.transaction('meta').objectStore('meta').getAllKeys());const r=await req(db.transaction('data').objectStore('data').get(['rtmw-m-133-v1',id]));db.close();return r.tracks.find(t=>t.key===r.active).rows.map(f=>({t:f.t,ok:f.points.some(p=>p.visibility>=.45),count:f.points.filter(p=>p.visibility>=.45).length}))})}
 const rows=await state(),index=rows.findIndex((f,i)=>f.t>1&&f.ok&&rows[i+1]?.ok)
 assert.ok(index>=0);const t=rows[index].t,next=rows[index+1].t,mid=(t+next)/2
 await v.evaluate((e,t)=>{e.pause();e.currentTime=t},mid)
 const read=()=>detail.locator(':scope > small').innerText()
 await p.waitForTimeout(300);assert.ok((await read()).includes('精细原帧 '+t.toFixed(3)))
 const shotHash=()=>detail.locator('canvas').evaluate(c=>c.toDataURL())
 const first=await shotHash();await detail.locator('summary').click();await detail.locator('summary').click();await p.waitForTimeout(400);assert.equal(await shotHash(),first)
 await v.evaluate(e=>e.play());await p.waitForTimeout(650);await v.evaluate(e=>e.pause());await p.waitForTimeout(180)
 assert.notEqual(await shotHash(),first)
 await v.evaluate(e=>e.currentTime=0);await p.waitForTimeout(250);assert.ok((await read()).includes('当前未显示'))
 await btn('定位最近精细帧').click();await v.evaluate((e,t)=>e.currentTime=t,mid)
 await btn('附近 2 秒逐采样细查').click();await p.getByText(/细查 \d+ 个实际采样。精细结果已独立保存/).waitFor({timeout:180000})
 const added=await state();assert.ok(added.length>rows.length)
 let modelRequests=0;await p.route('**/end2end.onnx',r=>{modelRequests++;return r.abort()});await p.reload();await btn(path.basename(clip)).click();await p.locator('.videoCard .signals').waitFor();await settings.click();await detail.locator('canvas').waitFor()
 await v.evaluate((e,t)=>e.currentTime=t,mid);await p.waitForTimeout(450);assert.ok((await read()).includes('精细原帧'));assert.equal(modelRequests,0)
 await btn('下一精细帧').click();await p.waitForTimeout(200);const label=await read()
 assert.ok(label.includes('精细原帧'));await v.evaluate((e,t)=>e.currentTime=t,added.reduce((a,b)=>a.count>b.count?a:b).t);await p.waitForTimeout(300);await detail.screenshot({path:screenshot})
 console.log({light:rows.length,refined:added.length,holdAt:mid,heldEvidence:t,label,restoredModelRequests:modelRequests})
}finally{await browser.close()}
