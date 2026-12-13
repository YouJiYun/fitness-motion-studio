import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createServer, request} from 'node:http'
import {execFile} from 'node:child_process'
import {access,lstat,mkdir,mkdtemp,readFile,readdir,rename,rm,symlink,unlink,writeFile} from 'node:fs/promises'
import {basename,dirname,join,resolve} from 'node:path'
import {randomUUID} from 'node:crypto'
import {promisify} from 'node:util'
import {createServer as createVite} from 'vite'
import {setTimeout as delay} from 'node:timers/promises'
import {localMedia,mediaMiddleware} from './local-media.mjs'
import {exportStore} from './local-media-storage.mjs'
import {discoverFFmpeg} from './local-media-ffmpeg.mjs'

test('loopback media origin, limits, cancellation and job cleanup',async t=>{
  const server=createServer((req,res)=>mediaMiddleware(req,res,()=>res.end()))
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  const base=`http://127.0.0.1:${server.address().port}`,url=base+'/api/local-transcode'
  const post=(body,headers={})=>fetch(url,{method:'POST',body,headers:{Origin:base,...headers}})
  try {
    assert.equal((await post('x',{Origin:'https://example.invalid'})).status,403)
    assert.equal((await post('x',{'Sec-Fetch-Site':'cross-site'})).status,403)
    assert.equal((await fetch(url,{method:'POST',body:'x'})).status,403)
    const caps=await (await fetch(base+'/api/media-capabilities')).json()
    assert.equal(caps.nativeTranscode,!!await discoverFFmpeg())
    if(!caps.nativeTranscode){t.diagnostic('Native FFmpeg unavailable; upload checks skipped');return}
    const jobs=async()=>(await readdir('node_modules/.local-media-private').catch(()=>[])).filter(n=>n.startsWith(`job-${process.pid}-`)).sort()
    const prior=await jobs()
    const waitFor=async callback=>{
      for(let i=0;i<100;i++){if(await callback())return;await delay(25)}
      assert.fail('Timed out waiting for workspace cleanup or upload')
    }
    const clean=()=>waitFor(async()=>JSON.stringify(await jobs())===JSON.stringify(prior))
    for(const text of ['#EXTM3U\n','ffconcat version 1.0\n']){
      const res=await post(text,{'Content-Type':'video/mp4'})
      assert.equal(res.status,415);await clean()
    }
    const partial=request(url,{method:'POST',headers:{Origin:base}})
    partial.on('error',()=>{})
    try {
      partial.write(Buffer.alloc(131072))
      await waitFor(async()=>(await jobs()).length>prior.length)
      assert.equal((await post('x')).status,429)
    } finally {partial.destroy()}
    await clean()
    const large=await new Promise((ok,no)=>{
      const req=request(url,{method:'POST',headers:{Origin:base,'Content-Length':201*1024*1024}},
        res=>{res.resume();ok(res.statusCode);req.destroy()})
      req.on('error',no);req.flushHeaders()
    })

    assert.equal(large,413);await clean()
  } finally {server.closeAllConnections();await new Promise(resolve=>server.close(resolve))}
})

test('registered multi-directory history survives restart; aborts and deletes spare unrelated files',async()=>{
  await mkdir('test-results',{recursive:true})
  const workspace=await mkdtemp(resolve('test-results','library-registry-'))
  const project=join(workspace,'project'),a=join(workspace,'folder-one'),b=join(workspace,'folder-two')
  const out=join(workspace,'synthetic-bytes'),meta={sourceName:'lift.mp4',exercise:'squat',layout:'portrait',alertCount:0,width:64,height:96,duration:1}
  try{
    await Promise.all([project,a,b].map(path=>mkdir(path)));await writeFile(out,'fixture')
    const store=exportStore(project),signal=new AbortController().signal
    const first=await store.save(out,meta,signal,a),second=await store.save(out,meta,signal,b)
    const restarted=exportStore(project)
    assert.deepEqual((await restarted.list()).map(x=>x.id),[second.id,first.id])
    assert.equal((await restarted.resolveRecord(first.id)).file,first.localPath)
    await assert.rejects(restarted.save(out,meta,AbortSignal.abort(),b))
    assert.deepEqual(await readdir(b),[basename(dirname(second.localPath))])
    assert.match(basename(second.localPath),/^lift-动作复盘-竖版-[0-9a-f]{12}\.mp4$/)
    assert.notEqual(basename(first.localPath),basename(second.localPath))
    const original=second.localPath+'.original'
    await rename(second.localPath,original);await writeFile(second.localPath,'unrelated')
    await assert.rejects(restarted.remove(second.id),{status:404})
    assert.equal(await readFile(second.localPath,'utf8'),'unrelated')
    await unlink(second.localPath);await rename(original,second.localPath)
    const keep=join(dirname(first.localPath),'keep.txt');await writeFile(keep,'keep')
    await restarted.remove(first.id)
    assert.deepEqual(await readdir(dirname(first.localPath)),['keep.txt'])
    assert.deepEqual((await restarted.list()).map(x=>x.id),[second.id])
    const old=randomUUID(),legacy=join(a,'motion-export-'+old),video=join(legacy,'video.mp4'),sidecar=join(legacy,'metadata.json')
    await mkdir(legacy);await writeFile(video,'fixture')
    await writeFile(sidecar,JSON.stringify({...first,id:old,localPath:video}))
    const fingerprint=async file=>{const s=await lstat(file,{bigint:true});return `${s.dev}:${s.ino}:${s.size}:${s.mtimeNs}`}
    await writeFile(join(project,'.local-media-library',old+'.json'),JSON.stringify({root:a,video:await fingerprint(video),meta:await fingerprint(sidecar)}))
    assert.equal((await restarted.resolveRecord(old)).file,video)
    await restarted.remove(old);await assert.rejects(lstat(legacy),{code:'ENOENT'})
  }finally{await rm(workspace,{recursive:true,force:true,maxRetries:5,retryDelay:100})}
})

test('explicit local library export, privacy, streaming, deletion and static isolation',async t=>{
  const bin=await discoverFFmpeg()
  if(!bin){t.skip('Native FFmpeg unavailable');return}
  await mkdir('test-results',{recursive:true})
  const root=await mkdtemp(resolve('test-results','local-library-')),dir=join(root,'exports')
  const app=await createVite({root,configFile:false,plugins:[localMedia()],logLevel:'silent',server:{host:'127.0.0.1',port:0,hmr:false,watch:null}})
  try{
    await app.listen()
    const base=`http://127.0.0.1:${app.httpServer.address().port}`
    const api=(path,init)=>fetch(base+path,init)
    const list=async()=>await (await api('/api/exports')).json()
    assert.deepEqual(await list(),{directory:dir,items:[]})
    const file=join(root,'synthetic.mp4')
    await promisify(execFile)(bin,['-v','error','-f','lavfi','-i','color=s=96x64:r=10','-t','0.5','-c:v','libx264',file],{windowsHide:true})
    const form=new FormData(),blob=new Blob([await readFile(file)],{type:'video/mp4'})
    form.append('source',blob,'source.mp4');form.append('rendered',blob,'rendered.mp4')
    const post=async headers=>{
      let r
      for(let i=0;i<100;i++){
        r=await api('/api/export-video',{method:'POST',headers:{Origin:base,...headers},body:form})
        if(r.status!==429) return r
        await r.arrayBuffer();await delay(20)
      }
      return r
    }
    const meta={sourceName:"深蹲'示例:训练?.mp4",exercise:'squat',layout:'landscape',alertCount:2,width:1,height:2,duration:99}
    const persist={'X-Persist-Export':'1','X-Export-Metadata':encodeURIComponent(JSON.stringify(meta))}
    for(const headers of [{},{'X-Export-Metadata':persist['X-Export-Metadata']},{...persist,'X-Private-Mode':'1'}]){
      const r=await post(headers);assert.equal(r.status,200);assert.equal(r.headers.get('x-export-id'),null)
      await r.arrayBuffer();await assert.rejects(access(dir),{code:'ENOENT'})
    }
    assert.equal((await post({...persist,Origin:'https://example.invalid'})).status,403)
    assert.equal((await post({...persist,'X-Export-Metadata':'%'})).status,400)
    const r=await post(persist);assert.equal(r.status,200)
    const bytes=Buffer.from(await r.arrayBuffer()),id=r.headers.get('x-export-id')
    assert.ok(id)
    const p='/api/exports/'+id,fileUrl=p+'/file',m=(await list()).items[0]
    assert.equal(m.id,id);assert.equal(m.size,bytes.length);assert.equal(m.sourceName,meta.sourceName)
    assert.deepEqual([m.width,m.height,m.duration],[96,64,0.5])
    assert.deepEqual(await readFile(m.localPath),bytes)
    assert.match(basename(m.localPath),/^深蹲'示例-训练-动作复盘-横版-[0-9a-f]{12}\.mp4$/)
    const entry=dirname(m.localPath),metadataFile=join(entry,'metadata.json')
    assert.deepEqual(JSON.parse(await readFile(metadataFile)),m)
    if(process.platform==='win32'){
      const ps=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
      const {stdout}=await promisify(execFile)(ps,['-NoProfile','-NonInteractive','-Command',
        `$sid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value;foreach($p in @($env:TEST_EXPORT_DIR,$env:TEST_EXPORT_FILE)){if([IO.Directory]::Exists($p)){$acl=[IO.Directory]::GetAccessControl($p)}else{$acl=[IO.File]::GetAccessControl($p)};$rules=@($acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier]));if($rules.Count -ne 1 -or $rules[0].IdentityReference.Value -ne $sid){throw 'unexpected export ACL'}};'ok'`],
        {windowsHide:true,env:{...process.env,TEST_EXPORT_DIR:dir,TEST_EXPORT_FILE:m.localPath}})
      assert.match(stdout,/ok/)
    }
    const head=await api(fileUrl,{method:'HEAD'})
    assert.equal(head.status,200);assert.equal(head.headers.get('content-length'),String(bytes.length))
    assert.match(head.headers.get('content-disposition'),/^inline;/)
    const download=await api(fileUrl+'?download=1',{headers:{Range:'bytes=0-4'}})
    assert.match(download.headers.get('content-disposition'),/^attachment;.*filename\*=UTF-8''%E6%B7%B1%E8%B9%B2%27/)
    assert.equal(download.status,206);assert.deepEqual(Buffer.from(await download.arrayBuffer()),bytes.subarray(0,5))
    for(const [range,start,end] of [['bytes=1-7',1,7],['bytes=-7',bytes.length-7,bytes.length-1],['bytes=10-',10,bytes.length-1]]){
      const part=await api(fileUrl,{headers:{Range:range}})
      assert.equal(part.status,206);assert.equal(part.headers.get('content-range'),`bytes ${start}-${end}/${bytes.length}`)
      assert.deepEqual(Buffer.from(await part.arrayBuffer()),bytes.subarray(start,end+1))
    }
    const unsat=await api(fileUrl,{headers:{Range:`bytes=${bytes.length}-`}})
    assert.equal(unsat.status,416);assert.equal(unsat.headers.get('content-range'),`bytes */${bytes.length}`)
    for(const path of ['/exports/'+id+'/metadata.json','/%2565xports/'+id+'/video.mp4','/@fs/'+entry.replaceAll('\\','/')+'/video.mp4','/%40fs/'+id]){
      assert.equal((await api(path)).status,403)
    }
    for(const path of [fileUrl,'/api/exports']){
      assert.equal((await api(path,{headers:{Origin:'https://example.invalid'}})).status,403)
      assert.equal((await api(path,{headers:{'Sec-Fetch-Site':'cross-site'}})).status,403)
    }
    const del=(path,origin=base)=>api(path,{method:'DELETE',headers:{Origin:origin}})
    assert.equal((await del(p,'https://example.invalid')).status,403)
    assert.equal((await del('/api/exports/%2e%2e%2f')).status,404)
    const moved=join(root,'owned-test-only')
    await rename(entry,moved);await symlink(moved,entry,process.platform==='win32'?'junction':'dir')
    assert.equal((await api(fileUrl)).status,404);assert.equal((await del(p)).status,404)
    assert.deepEqual((await list()).items,[])
    await unlink(entry);await rename(moved,entry)
    await mkdir(join(root,'public'));await symlink(entry,join(root,'public','alias'),process.platform==='win32'?'junction':'dir')
    assert.equal((await api('/alias/'+encodeURIComponent(basename(m.localPath)))).status,403)
    await writeFile(join(dir,'unmanaged.txt'),'unrelated')
    assert.equal((await del(p)).status,204);assert.deepEqual((await list()).items,[])
    await assert.rejects(lstat(entry),{code:'ENOENT'})
    assert.equal(await readFile(join(dir,'unmanaged.txt'),'utf8'),'unrelated')
  }finally{await app.close();await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:100})}
})
