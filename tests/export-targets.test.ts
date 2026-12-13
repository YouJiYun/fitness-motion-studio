import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {access,link,mkdir,mkdtemp,readFile,readdir,rename,rm,symlink,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {randomUUID} from 'node:crypto'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {createExportTargets} from '../scripts/export-targets.mjs'

async function server(service:ReturnType<typeof createExportTargets>){
  const http=createServer(async (req,res)=>{
    if(!await service.handle(req,res)){res.writeHead(404);res.end()}
  })
  await new Promise<void>(ok=>http.listen(0,'127.0.0.1',ok))
  const origin=`http://127.0.0.1:${(http.address() as {port:number}).port}`
  function post(path:string,data:unknown,headers:Record<string,string>={}){
    return fetch(origin+'/api/'+path,{method:'POST',headers:{origin,'content-type':'application/json','x-motion-user-action':'1',...headers},body:JSON.stringify(data)})
  }
  return {origin,post,close:()=>new Promise<void>(ok=>http.close(()=>ok()))}
}
test('unsupported platforms return capabilities without creating a config or starting a picker',async()=>{
  const api=await server(createExportTargets(process.cwd(),{platform:'linux',picker:()=>assert.fail()}))
  try{
    assert.deepEqual(await (await fetch(api.origin+'/api/export-config')).json(),{
      directory:resolve('exports'),canPickFolder:false,canOpenFolder:false})
    assert.equal((await api.post('pick-folder',{})).status,503)
    assert.equal((await api.post('export-config',{}, {origin:'https://other.invalid'})).status,403)
  }finally{await api.close()}
})
test('only validated directories persist; picker and explorer operate on trusted arguments', {skip:process.platform!=='win32'},async()=>{
  const parent=resolve('test-results')
  await mkdir(parent,{recursive:true})
  const root=await mkdtemp(join(parent,'export-targets-'))
  const project=join(root,'workbench'),first=join(root,'甲 视频'),second=join(root,'B & more'),configDir=join(root,'settings')
  const id=randomUUID(),video=join(first,'video.mp4')
  const launches:unknown[]=[],resolutions:string[]=[]
  let choice='',picks=0,registered=video,dest='',saves=0
  const plays:string[]=[]
  await Promise.all([project,first,second].map(p=>mkdir(p)))
  await writeFile(video,'fixture')
  const options={configDir,picker:()=>{picks++;return choice},launcher:(exe:string,args:string[])=>{launches.push([exe,args])},
    player:(path:string)=>plays.push(path),savePicker:(path:string)=>{assert.equal(path,video);saves++;return dest},
    resolveRecord:(key:string)=>{resolutions.push(key);return key===id?{meta:{id,size:7},file:registered}:null}}
  const svc=createExportTargets(project,options),api=await server(svc)
  const expectConfig=(directory:string)=>({directory,canPickFolder:true,canOpenFolder:true})
  try{
    const config='/api/export-config'
    assert.deepEqual(await (await fetch(api.origin+config)).json(),expectConfig(join(project,'exports')))
    assert.equal((await api.post('export-config',{directory:first},{'x-motion-user-action':''})).status,403)
    assert.deepEqual(await (await api.post('export-config',{directory:first})).json(),expectConfig(first))
    assert.deepEqual(await readdir(first),['video.mp4'])
    assert.equal(await createExportTargets(project,options).getDirectory(),first)
    const nested=join(root,'new space','新建','videos')
    for(const directory of [root,nested]){
      assert.deepEqual(await (await api.post('export-config',{directory})).json(),expectConfig(directory))
      assert.equal(await svc.getDirectory(),directory)
    }
    assert.deepEqual(await readdir(nested),[])
    const fallback=join(project,'exports')
    assert.deepEqual(await readdir(project),[])
    assert.deepEqual(await (await api.post('export-config',{directory:fallback})).json(),expectConfig(fallback))
    assert.equal(await svc.getDirectory(),fallback)
    assert.deepEqual(await readdir(fallback),[])
    const ps=join(process.env.SystemRoot!,'System32','WindowsPowerShell','v1.0','powershell.exe')
    const acl=await promisify(execFile)(ps,['-NoProfile','-NonInteractive','-Command',
      "$acl=[IO.Directory]::GetAccessControl($env:MOTION_FIXTURE_DIR);$sid=[Security.Principal.WindowsIdentity]::GetCurrent().User;$rules=$acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier]);[Console]::Write(($acl.AreAccessRulesProtected -and $rules.Count -eq 1 -and $rules[0].IdentityReference -eq $sid))"],
      {shell:false,windowsHide:true,env:{...process.env,MOTION_FIXTURE_DIR:fallback}})
    assert.equal(acl.stdout,'True')
    assert.equal((await api.post('pick-folder',{}, {'x-motion-user-action':''})).status,403)
    assert.equal((await api.post('pick-folder',{}, {'sec-fetch-site':'cross-site'})).status,403)
    assert.equal(picks,0)
    assert.deepEqual(await (await api.post('pick-folder',{})).json(),{cancelled:true})
    choice=second
    assert.deepEqual(await (await api.post('pick-folder',{})).json(),expectConfig(second))
    assert.equal(await createExportTargets(project,options).getDirectory(),second)
    const alias=join(root,'alias')
    await symlink(first,alias,'junction')
    const readOnly=join(root,'no-write')
    await mkdir(readOnly)
    await promisify(execFile)(ps,['-NoProfile','-NonInteractive','-Command',
      "$ErrorActionPreference='Stop';$acl=[IO.Directory]::GetAccessControl($env:MOTION_FIXTURE_DIR);$sid=[Security.Principal.WindowsIdentity]::GetCurrent().User;$acl.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($sid,'CreateFiles','Deny')));[IO.Directory]::SetAccessControl($env:MOTION_FIXTURE_DIR,$acl)"],
      {shell:false,windowsHide:true,env:{...process.env,MOTION_FIXTURE_DIR:readOnly}})
    for(const directory of [readOnly,project,join(project,'new','nested'),configDir,process.env.SystemRoot,'\\\\server\\share','\\\\?\\C:\\foo',
      'C:\\','C:\\Windows.\\System32',first+'\\..\\B & more',first+':stream',video,alias,join(alias,'missing','nested')]){
      assert.equal((await api.post('export-config',{directory})).status,400,String(directory))
    }
    await assert.rejects(access(join(first,'missing')),{code:'ENOENT'})
    await assert.rejects(access(join(project,'new')),{code:'ENOENT'})
    choice=alias
    assert.equal((await api.post('pick-folder',{})).status,400)
    assert.deepEqual(await (await fetch(api.origin+config)).json(),expectConfig(second))
    for(const payload of [{file:video},{id,args:['/root,']},{exe:'calc.exe'},null]){
      assert.equal((await api.post('open-export-folder',payload)).status,400)
    }
    assert.equal((await api.post('open-export-folder',{id:video})).status,404)
    assert.deepEqual(resolutions,[])
    assert.equal((await api.post('open-export-folder',{id:randomUUID()})).status,404)
    assert.deepEqual(await (await api.post('open-export-folder',{})).json(),{ok:true})
    assert.deepEqual(await (await api.post('open-export-folder',{id})).json(),{ok:true})
    registered=join(alias,'video.mp4')
    assert.notEqual((await api.post('open-export-folder',{id})).status,200)
    registered=join(first,'video.exe')
    assert.equal((await api.post('open-export-folder',{id})).status,404)
    const explorer=join(process.env.SystemRoot!,'explorer.exe')
    assert.deepEqual(launches,[[explorer,[`"${second}"`]],[explorer,[`/select,"${video}"`]]])
    registered=video
    for(const route of ['open-export-file','save-export-as']){
      for(const payload of [{id,path:video},{id,command:'test'}, {id,destination:dest}]){
        assert.equal((await api.post(route,payload)).status,400)
      }
      for(const payload of [{},{id:video},{id:randomUUID()}])assert.equal((await api.post(route,payload)).status,404)
      assert.equal((await api.post(route,{id},{'x-motion-user-action':''})).status,403)
      assert.equal((await api.post(route,{id},{origin:'https://other.invalid'})).status,403)
    }
    assert.equal(saves,0);assert.deepEqual(plays,[])
    assert.equal((await api.post('open-export-file',{id})).status,200)
    assert.deepEqual(plays,[video])
    assert.deepEqual(await (await api.post('save-export-as',{id})).json(),{cancelled:true})
    const hard=join(first,'hard.mp4')
    await writeFile(hard,'prior');await link(hard,hard+'.link')
    for(dest of [video,join(project,'copy.mp4'),join(alias,'copy.mp4'),join(first,'bad.exe'),hard]){
      assert.equal((await api.post('save-export-as',{id})).status,400,dest)
    }
    assert.equal(await readFile(hard,'utf8'),'prior')
    dest=join(nested,'另存 copy.mp4')
    for(const exists of [false,true]){
      if(exists)await writeFile(dest,'replace me')
      assert.deepEqual(await (await api.post('save-export-as',{id})).json(),{name:'另存 copy.mp4',size:7})
      assert.equal(await readFile(dest,'utf8'),'fixture')
    }
    assert.deepEqual(await readdir(configDir),['directory.json'])
    await rename(second,second+'-offline')
    assert.equal(await svc.getConfiguredDirectory(),second)
    await assert.rejects(svc.getDirectory())
    await symlink(first,second,'junction')
    await assert.rejects(svc.getDirectory())
    assert.notEqual((await api.post('open-export-folder',{})).status,200)
    assert.equal(launches.length,2)
  }finally{await api.close();await rm(root,{force:true,recursive:true})}
})
