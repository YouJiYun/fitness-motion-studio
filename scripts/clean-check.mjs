import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',headless:true,args:['--enable-unsafe-swiftshader']})
try{
  const p=await browser.newPage()
  await p.goto('http://127.0.0.1:5187/');const button=name=>p.getByRole('button',{name,exact:true})
  if(!process.argv[2])throw Error('请提供获授权的高翻测试视频文件。')
  await p.locator('input[type=file]').setInputFiles(process.argv[2]);await p.getByRole('tab',{name:'设置与精细'}).click();const config=p.locator('.config');await config.getByRole('button',{name:'地面高翻'}).click();await config.getByRole('button',{name:'开始分析'}).click();await p.locator('.videoCard .signals').waitFor({timeout:120000});await p.getByRole('tab',{name:'逐次数据'}).click()
  await p.getByRole('heading',{name:'逐次动作证据'}).waitFor({timeout:120000})
  await button('下一采样帧').click()
  await p.getByText('手动添加或修正重复边界',{exact:true}).click()
  const sel=p.getByLabel('要校正的重复'),count=await sel.locator('option').count()-1
  let times=[.5,1.3,1.6,2]
  if(count){await sel.selectOption('0');times=await p.locator('.bounds input').evaluateAll(nodes=>nodes.map(n=>Number(n.value)))}
  for(const [i,t] of times.entries())await p.locator('.bounds input').nth(i).fill(String(t))
  await p.getByLabel('完整重复',{exact:true}).check();await button('应用边界').click()
  await button('归档评估报告').click()
  const wait=p.waitForEvent('download');await button('导出 JSON').click()
  const json=JSON.parse(await readFile(await (await wait).path(),'utf8'))
  assert.equal(json.settings.exercise,'powerClean');assert.ok(json.sampleCount>20)
  const manual=json.repetitions.find(r=>r.manual);assert.ok(manual.extension>manual.start&&manual.extension<manual.turn)
  assert.equal(manual.catchAngles.length,2);assert.equal(manual.down,undefined)
  await p.reload();await p.getByRole('button',{name:/^成品与归档/}).click();await p.getByRole('button',{name:/^评估报告/}).click();await p.locator('.historyline button').first().click()
  await p.getByText('接杠时膝内夹角',{exact:false}).first().waitFor()
  console.log(JSON.stringify({samples:json.sampleCount,candidates:count,manualObservedT:manual.turn,angles:manual.catchAngles.map(v=>v.value!==null?'measured':'withheld')}))
}finally{await browser.close()}
