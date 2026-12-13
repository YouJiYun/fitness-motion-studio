// Run against the actual app using an authorized, audible H.264 exercise clip.
import assert from 'node:assert/strict'
import {readFile,mkdtemp,stat,rmdir} from 'node:fs/promises'
import {join,resolve,dirname} from 'node:path'
import {homedir} from 'node:os'
import {spawnSync} from 'node:child_process'
import {chromium} from 'playwright-core'

const [clip,blank]=process.argv.slice(2),ff=process.env.FFMPEG_PATH
if(!clip||!ff)throw Error('Provide a licensed motion clip and FFMPEG_PATH.')
const root='http://127.0.0.1:5187',base=await mkdtemp(join(homedir(),'Videos','motion-entry-')),custom=join(base,'新建 输出','公开样片')
const browser=await chromium.launch({channel:'msedge',args:['--enable-unsafe-swiftshader','--autoplay-policy=no-user-gesture-required']})
const ctx=await browser.newContext(),p=await ctx.newPage();p.setDefaultTimeout(20000)
const dialog=p.getByRole('dialog',{name:'导出分析视频'}),button=(name,where=p)=>where.getByRole('button',{name,exact:true})
const original=(await (await ctx.request.get(root+'/api/export-config')).json()).directory
const headers={Origin:root,'X-Motion-User-Action':'1'},name=`DVIDS-导出入口-${Date.now()}.mp4`
const errors=[];p.on('pageerror',e=>errors.push(e.message))
let record
try{
  await p.goto(root)
  await button('导出复盘视频').click();await button('前往训练素材库',dialog).waitFor()
  await button('查看成品与归档',dialog).click();await p.locator('.finishedLibrary').waitFor()
  const chooser=p.waitForEvent('filechooser');await p.locator('.rail .importVideo').click()
  await (await chooser).setFiles({name,buffer:await readFile(clip),mimeType:'video/mp4'})
  await button('导出复盘视频').click();await button('一键分析并生成复盘视频',dialog).waitFor()
  await dialog.getByLabel('动作',{exact:true}).selectOption('deadlift')
  await button('更改目录…',dialog).click();await dialog.getByLabel('新的本机文件夹').fill(custom)
  await button('应用保存路径',dialog).click()
  await p.waitForFunction(path=>document.querySelector('[aria-label="当前导出保存路径"]').value===path,custom)
  assert.ok((await stat(custom)).isDirectory());await dialog.getByLabel('画幅').selectOption('landscape')
  const started=Date.now();await button('一键分析并生成复盘视频',dialog).click()
  await dialog.getByLabel('分析进度').waitFor();await dialog.getByLabel('合成进度').waitFor({timeout:180000})
  const compositionStart=Date.now()
  await dialog.getByLabel('本机成品路径').waitFor({timeout:180000})
  const localPath=await dialog.getByLabel('本机成品路径').inputValue(),items=(await(await ctx.request.get(root+'/api/exports')).json()).items
  record=items.find(r=>r.localPath===localPath&&r.sourceName===name)
  assert.ok(record&&record.exercise==='deadlift'&&resolve(localPath).startsWith(resolve(custom)+'\\'))
  const decode=spawnSync(ff,['-hide_banner','-i',localPath,'-map','0:v:0','-map','0:a:0','-f','null','-'],{encoding:'utf8'})
  assert.equal(decode.status,0,decode.stderr);assert.match(decode.stderr,/Video: h264/);assert.match(decode.stderr,/1280x720/);assert.match(decode.stderr,/Audio: aac/)
  const still=spawnSync(ff,['-v','error','-ss','1','-i',localPath,'-frames:v','1','-vf','scale=128:72','-pix_fmt','rgb24','-f','rawvideo','-'])
  assert.equal(still.status,0);assert.equal(still.stdout.length,128*72*3)
  for(const [x0,x1] of [[4,70],[91,126]]){
    const rgb=new Set();for(let x=x0;x<x1;x++)for(let y=15;y<62;y++){const off=(y*128+x)*3;rgb.add(still.stdout.readUIntBE(off,3))}
    assert.ok(rgb.size>100,'Expected nonblank video and instrument regions')
  }
  const elapsed=Date.now()-started,composeMs=Date.now()-compositionStart
  await p.reload();await p.getByRole('heading',{name,exact:true}).waitFor();await p.locator('.signals').waitFor()
  await button('导出复盘视频').click();await button('生成分析视频',dialog).waitFor()
  await button('关闭导出',dialog).click()
  await p.locator('.rail .privateCheck input').check();await p.reload();await p.getByRole('heading',{name:'尚未选择训练视频'}).waitFor()
  await button('导出复盘视频').click();await button('前往训练素材库',dialog).click();await button(name).waitFor()
  if(blank){
    const select=p.waitForEvent('filechooser');await p.locator('.rail .importVideo').click();await (await select).setFiles(blank);await button('导出复盘视频').click()
    await button('一键分析并生成复盘视频',dialog).click()
    await dialog.getByRole('alert').filter({hasText:'未检测到人物'}).waitFor({timeout:120000})
    assert.equal(await dialog.getByLabel('本机成品路径').count(),0)
    await button('一键分析并生成复盘视频',dialog).waitFor()
  }
  assert.deepEqual(errors,[]);console.log(JSON.stringify({emptyEntry:true,oneClick:true,autoRestore:true,privacyNoAutoRestore:true,elapsed,composeMs,bytes:record.size,layout:[record.width,record.height],seconds:record.duration,sound:'AAC',nonblankBothRegions:true}))
}finally{
  try{
    const items=(await(await ctx.request.get(root+'/api/exports')).json()).items
    for(const r of items.filter(r=>r.sourceName===name&&r.localPath.startsWith(custom+'\\')))assert.ok((await ctx.request.delete(`${root}/api/exports/${r.id}`,{headers})).ok())
    const current=(await(await ctx.request.get(root+'/api/export-config')).json()).directory
    if(current===custom)assert.ok((await ctx.request.post(root+'/api/export-config',{headers,data:{directory:original}})).ok())
    for(const dir of [custom,dirname(custom),base])await rmdir(dir).catch(e=>{if(e.code!=='ENOENT')throw e})
  }finally{await browser.close()}
}
