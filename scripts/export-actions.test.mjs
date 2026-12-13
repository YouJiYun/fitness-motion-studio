import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {mkdir,mkdtemp,rm} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import test from 'node:test'
import {chromium} from 'playwright-core'
import {build} from 'vite'

const edge=join(process.env['ProgramFiles(x86)']||'','Microsoft','Edge','Application','msedge.exe')
test('disk file actions use ID-only requests and report cancellation, open errors and download handoff',
  {skip:!existsSync(edge)},async()=>{
  const entry='virtual:file-actions'
  const result=await build({configFile:false,logLevel:'error',plugins:[{
    name:'isolated-actions',resolveId:id=>id===entry?'\0'+id:null,
    load:id=>id==='\0'+entry?`
      import React from 'react';import {createRoot} from 'react-dom/client'
      import {FileActions} from '/src/export-library.tsx'
      const record={id:'fixture',ext:'mp4',size:7,storage:'disk',localPath:'D:\\\\Space Here\\\\clip.mp4'}
      createRoot(document.body).render(React.createElement(FileActions,{record,url:'/clip',name:'clip.mp4'}))
    `:null}],define:{'process.env.NODE_ENV':'"production"'},build:{write:false,rollupOptions:{input:entry,output:{format:'iife',inlineDynamicImports:true}}}})
  const code=[result].flat().flatMap(r=>r.output).find(x=>x.type==='chunk').code
  await mkdir('test-results',{recursive:true})
  const root=await mkdtemp(resolve('test-results','headless-actions-'))
  let context
  try{
    context=await chromium.launchPersistentContext(join(root,'profile'),{headless:true,executablePath:edge,downloadsPath:root})
    const page=await context.newPage(),calls=[]
    await page.route('**/*',async r=>{
      const path=new URL(r.request().url()).pathname
      if(path==='/')return r.fulfill({contentType:'text/html',body:'<!doctype html><body></body>'})
      calls.push(path)
      assert.deepEqual(r.request().postDataJSON(),{id:'fixture'})
      assert.equal(r.request().headers()['x-motion-user-action'],'1')
      return r.fulfill(path.endsWith('open-export-file')?{status:500,json:{error:'测试错误'}}:{json:path.endsWith('save-export-as')?{cancelled:true}:{ok:true}})
    })
    await page.goto('http://127.0.0.1:12345')
    await page.evaluate(()=>{window.showSaveFilePicker=undefined;document.addEventListener('click',e=>{if(e.target.closest('a'))e.preventDefault()})})
    await page.addScriptTag({content:code})
    const click=name=>page.getByRole('button',{name}).click()
    await click('选择位置另存为…');await page.getByRole('status').filter({hasText:'已取消另存为'}).waitFor()
    await click('用系统默认播放器打开');await page.getByRole('alert').filter({hasText:'测试错误'}).waitFor()
    await click('打开所在文件夹');await page.getByRole('status').filter({hasText:'选中成品'}).waitFor()
    await page.getByRole('link',{name:/浏览器下载/}).click();await page.getByRole('status').filter({hasText:'请在浏览器下载记录中确认'}).waitFor()
    assert.deepEqual(calls,['/api/save-export-as','/api/open-export-file','/api/open-export-folder'])
  }finally{await context?.close();await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:100})}
})
