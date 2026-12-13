import {execFile,spawn} from 'node:child_process'
import {createHash,randomUUID} from 'node:crypto'
import {lstat,open,realpath,rename,unlink} from 'node:fs/promises'
import {join,resolve,win32} from 'node:path'
import {pipeline} from 'node:stream/promises'
import {fileURLToPath} from 'node:url'
import {promisify} from 'node:util'

const exec=promisify(execFile)
const script=fileURLToPath(new URL('./export-target-folder.ps1',import.meta.url))
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const failure=(status,message)=>Object.assign(new Error(message),{status})
const invalid=()=>failure(400,'请选择本机固定磁盘上的可写位置，避开系统、项目目录及链接')
const fold=s=>s.toLowerCase()
const within=(path,base)=>!!base&&(fold(path)===fold(base)||fold(path).startsWith(fold(base)+'\\'))
function localPath(value){
  if(typeof value!=='string'||value.length>240||!value.isWellFormed()||!/^[a-z]:\\/i.test(value)) throw invalid()
  const path=value.replace(/\\$/,'')
  if(path.length<=3 || path.slice(3).split('\\').some(p=>!p||/[\/:*?"<>|,\x00-\x1f]/.test(p)||/[ .]$/.test(p)||
      /^(?:con|prn|aux|nul|conin\$|conout\$|(?:com|lpt)[1-9¹²³]) *(?:\.|$)/i.test(p)||/\.\{[0-9a-f-]+\}$/i.test(p))) throw invalid()
  return path
}
async function native(operation,path){
  const ps=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
  const {stdout}=await exec(ps,['-NoLogo','-NoProfile','-NonInteractive','-STA','-ExecutionPolicy','Bypass','-File',script,operation],
    {shell:false,windowsHide:true,encoding:'utf8',timeout:['Pick','Save'].includes(operation)?180000:15000,maxBuffer:16384,env:{...process.env,MOTION_TARGET_PATH:path||''}})
  return stdout
}
function launch(exe,args){
  return new Promise((ok,no)=>{
    const child=spawn(exe,args,{shell:false,windowsVerbatimArguments:true,windowsHide:true,stdio:'ignore',detached:true})
    child.once('error',no);child.once('spawn',()=>{child.unref();ok()})
  })
}
function localRequest(req){
  const {socket,headers:h}=req
  if(!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(socket.remoteAddress) ||
     !/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/i.test(h.host||'')) return false
  let url
  try {url=new URL(`${socket.encrypted?'https':'http'}://${h.host}`)} catch{return false}
  const read=req.method==='GET'
  return Number(url.port||(socket.encrypted?443:80))===socket.localPort &&
    (h.origin===url.origin || (!h.origin&&read)) &&
    (!h['sec-fetch-site']||h['sec-fetch-site']==='same-origin'||(read&&h['sec-fetch-site']==='none'))
}
async function body(req,fields){
  if(!/^application\/json(?:;\s*charset=utf-8)?$/i.test(req.headers['content-type']||'')) throw failure(415,'仅支持 JSON')
  let size=0;const chunks=[]
  for await(const chunk of req){size+=chunk.length;if(size>4096)throw failure(413,'请求过大');chunks.push(chunk)}
  let v
  try{v=JSON.parse(Buffer.concat(chunks).toString('utf8'))}catch{throw failure(400,'JSON 无效')}
  if(!v||typeof v!=='object'||Array.isArray(v)||!Object.keys(v).every(k=>fields.includes(k))) throw failure(400,'请求字段无效')
  return v
}
const routes=new Set(['/api/export-config','/api/pick-folder','/api/open-export-folder','/api/open-export-file','/api/save-export-as'])
export const isExportTargetRoute=path=>routes.has(path)
export function createExportTargets(project=process.cwd(),{resolveRecord,picker=()=>native('Pick'),savePicker=file=>native('Save',file),
  player=file=>native('Play',file),launcher=launch,configDir,
  platform=process.platform}={}){
  project=resolve(project)
  const fallback=join(project,'exports'),available=platform==='win32'
  const privateDir=configDir??join(process.env.LOCALAPPDATA||'', 'MotionAtlas','export-targets',
    createHash('sha256').update(fold(project)).digest('hex').slice(0,32))
  const file=join(privateDir,'directory.json')
  const config=directory=>({directory,canPickFolder:available,canOpenFolder:available})
  let busy=false
  async function inspect(path,type,optional=false){
    try{
      localPath(path)
      // Check the volume and every parent before Node follows anything into another mount.
      if(await native(optional?'Optional':'Inspect',path)==='missing')return null
      const st=await lstat(path)
      if(!(type==='dir'?st.isDirectory():st.isFile()&&st.nlink===1)||fold(await realpath(path))!==fold(path)) throw invalid()
      return st
    }catch{throw invalid()}
  }
  function allowed(value){
    const path=localPath(value)
    if(fold(path)===fold(fallback))return fallback
    const env=process.env
    if(within(path,project)||within(path,privateDir)||/\\[^\\ .]{0,6}~\d+(?:\.[^\\ .]{1,3})?(?:\\|$)/i.test(path)||
        [env.SystemRoot,env.ProgramFiles,env['ProgramFiles(x86)'],env.ProgramW6432,env.ProgramData,env.LOCALAPPDATA,env.APPDATA]
          .some(d=>within(path,d))||
        /\\(?:Windows|Program Files(?: \(x86\))?|ProgramData|AppData|System Volume Information|\$Recycle\.Bin|Recovery|Boot|EFI|\.git|\.local-media-library|\.?motion-export-[^\\]*)(?:\\|$)/i.test(path)) throw invalid()
    return path
  }
  async function saved(){
    if(!available)return fallback
    checkPrivate()
    const before=await inspect(file,'file',true)
    if(!before)return fallback
    const h=await open(file,'r')
    try{
      const st=await h.stat()
      if(!st.isFile()||st.size>4096||st.nlink!==1||st.ino!==before.ino||st.dev!==before.dev)throw invalid()
      return allowed(JSON.parse(await h.readFile('utf8')).directory)
    }finally{await h.close()}
  }
  async function getDirectory(){
    const dir=await saved()
    if(available && !await inspect(dir,'dir',dir===fallback))await inspect(project,'dir')
    return dir
  }
  function checkPrivate(){
    localPath(privateDir)
    if(within(privateDir,project))throw failure(500,'私有设置不能存放在项目目录中')
  }
  async function prepareDirectory(directory,create=false){
    if(directory===fallback){
      await inspect(project,'dir')
      try{await native('Fallback',fallback)}catch{throw invalid()}
    }else if(create){try{await native('Create',directory)}catch{throw invalid()}}
    await inspect(directory,'dir')
  }
  async function setDirectory(value){
    const directory=allowed(value)
    await prepareDirectory(directory,true)
    const probe=join(directory,`.motion-write-${randomUUID()}`)
    try{
      const h=await open(probe,'wx',0o600)
      try{await h.writeFile('1')}finally{try{await h.close()}finally{await unlink(probe)}}
    }catch{throw invalid()}
    checkPrivate()
    await native('Private',privateDir)
    const tmp=join(privateDir,`${randomUUID()}.new`)
    const h=await open(tmp,'wx',0o600)
    try{
      try{await h.writeFile(JSON.stringify({directory}));await h.sync()}finally{await h.close()}
      await rename(tmp,file)
    }finally{await unlink(tmp).catch(e=>{if(e.code!=='ENOENT')throw e})}
    return config(directory)
  }
  async function registered(id){
    if(typeof id!=='string'||!uuid.test(id)||!resolveRecord)throw failure(404,'未找到成品')
    const r=await resolveRecord(id)
    if(!r||r.meta?.id!==id||typeof r.file!=='string'||win32.extname(r.file).toLowerCase()!=='.mp4')throw failure(404,'未找到成品')
    await inspect(r.file,'file')
    return r
  }
  async function saveAs(id,source,res){
    const choice=await savePicker(source)
    if(!choice||res.destroyed)return {cancelled:true}
    const dest=localPath(choice),parent=allowed(win32.dirname(dest))
    if(dest!==choice||win32.extname(dest).toLowerCase()!=='.mp4'||fold(source)===fold(dest))throw invalid()
    await inspect(parent,'dir')
    const prior=await inspect(dest,'file',true)
    // Re-resolve the registration after the modal dialog, which may be open for minutes.
    const r=await registered(id)
    if(r.file!==source)throw failure(409,'成品已更改')
    const temp=prior?join(parent,`.motion-save-${randomUUID()}.new`):dest
    const input=await open(source,'r')
    try{
      const st=await input.stat(),current=await inspect(source,'file')
      if(st.ino!==current.ino||st.dev!==current.dev||st.size!==r.meta.size)throw failure(409,'成品已更改')
      const out=await open(temp,'wx',0o600)
      try{
        try{
          await pipeline(input.createReadStream(),out.createWriteStream())
          if((await lstat(temp)).size!==st.size)throw failure(409,'另存文件大小不符')
          await registered(id)
        }finally{await out.close()}
        if(prior){
          const now=await inspect(dest,'file')
          if(prior.ino!==now.ino||prior.dev!==now.dev||prior.mtimeMs!==now.mtimeMs)throw failure(409,'目标文件已更改')
          await rename(temp,dest)
        }
        return {name:win32.basename(dest),size:st.size}
      }catch(e){await unlink(temp);throw e}
    }finally{await input.close()}
  }
  async function handle(req,res,path=req.url.split('?')[0]){
    if(!isExportTargetRoute(path))return false
    const send=(status,value)=>{
      if(!res.destroyed){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(value))}
    }
    let active=false
    try{
      if(!localRequest(req))throw failure(403,'仅允许本机同源请求')
      if(req.method==='GET'&&path==='/api/export-config')send(200,config(await saved()))
      else{
        if(req.method!=='POST')throw failure(405,'不支持的 HTTP 方法')
        if(!available)throw failure(503,'仅 Windows 支持本机目录设置')
        if(req.headers['x-motion-user-action']!=='1')throw failure(403,'需要用户点击')
        const data=await body(req,path==='/api/export-config'?['directory']:path==='/api/pick-folder'?[]:['id'])
        if(busy)throw failure(409,'另一个目录操作正在进行')
        busy=true;active=true
        if(path==='/api/export-config')send(200,await setDirectory(data.directory))
        else if(path==='/api/pick-folder'){
          const picked=await picker()
          send(200,picked?await setDirectory(picked):{cancelled:true})
        }else{
          const explorer=join(process.env.SystemRoot,'explorer.exe')
          if(path==='/api/open-export-folder'&&!Object.hasOwn(data,'id')){
            const dir=await saved()
            await prepareDirectory(dir);await launcher(explorer,[`"${dir}"`]);send(200,{ok:true})
          }else{
            const r=await registered(data.id)
            if(path==='/api/save-export-as')send(200,await saveAs(data.id,r.file,res))
            else{
              if(path==='/api/open-export-file'){
                try{await player(r.file)}catch{throw failure(500,'Windows 未能打开成品，请检查 MP4 默认播放器设置')}
              }
              else await launcher(explorer,[`/select,"${r.file}"`])
              send(200,{ok:true})
            }
          }
        }
      }
    }catch(e){send(e.status||500,{error:e.status?e.message:'本机目录服务不可用'})}
    finally{if(active)busy=false}
    return true
  }
  return {handle,getDirectory,getConfiguredDirectory:saved}
}
