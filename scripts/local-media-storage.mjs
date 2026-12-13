import {execFile} from 'node:child_process'
import {constants} from 'node:fs'
import {chmod,lstat,mkdir,mkdtemp,open,readdir,realpath,rename,rmdir,unlink,writeFile,copyFile} from 'node:fs/promises'
import {randomUUID} from 'node:crypto'
import {basename,isAbsolute,join,normalize,relative,resolve,sep} from 'node:path'
import {pipeline} from 'node:stream/promises'
import {promisify} from 'node:util'
import {fail} from './local-media-upload.mjs'

const exec=promisify(execFile),win=process.platform==='win32'
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const missing=()=>fail(404,'未找到成品')
const invalid=()=>fail(400,'导出元数据无效')
const equalPath=(a,b)=>win?normalize(a).toLowerCase()===normalize(b).toLowerCase():normalize(a)===normalize(b)

async function safeDir(path) {
  if(!(await lstat(path)).isDirectory() || !equalPath(await realpath(path),path)) throw missing()
}
export async function secureDirectory(path) {
  await mkdir(path,{mode:0o700}).catch(e=>{if(e.code!=='EEXIST') throw e})
  await safeDir(path)
  if(!win){await chmod(path,0o700);return}
  // Replace, rather than augment, any pre-existing explicit and inherited grants.
  const command=`$ErrorActionPreference='Stop';$sid=[Security.Principal.WindowsIdentity]::GetCurrent().User;$acl=New-Object Security.AccessControl.DirectorySecurity;$acl.SetAccessRuleProtection($true,$false);$acl.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($sid,'FullControl','ContainerInherit,ObjectInherit','None','Allow')));[IO.Directory]::SetAccessControl($env:MOTION_PRIVATE_DIRECTORY,$acl)`
  await exec(join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe'),['-NoProfile','-NonInteractive','-Command',command],{windowsHide:true,env:{...process.env,MOTION_PRIVATE_DIRECTORY:path}})
}
function metadata(value,complete=false){
  if(!value || typeof value!=='object' || Array.isArray(value)) throw invalid()
  const text=(k,max)=>{
    const s=value[k]
    if(typeof s!=='string' || !s.trim() || s.length>max || /[\u0000-\u001f\u007f]/u.test(s) || !s.isWellFormed()) throw invalid()
    return s.trim()
  }
  const num=(k,min,max,integer=true)=>{
    const n=value[k]
    if(!Number.isFinite(n) || integer&&!Number.isSafeInteger(n) || n<min || n>max) throw invalid()
    return n
  }
  const sourceName=basename(text('sourceName',300).replaceAll('\\','/')),exercise=value.exercise,layout=value.layout
  if(!sourceName || !['squat','deadlift','powerClean'].includes(exercise) || !['portrait','landscape'].includes(layout)) throw invalid()
  return {sourceName,exercise,layout,alertCount:num('alertCount',0,1e7),...(complete?{
    title:text('title',360),width:num('width',1,32768),height:num('height',1,32768),duration:num('duration',0,181,false)}:{})}
}
export function persistence(headers){
  if(headers['x-persist-export']!=='1' || headers['x-private-mode']==='1') return null
  try{
    const v=JSON.parse(decodeURIComponent(headers['x-export-metadata']))
    if(v.privateMode===true || v.persist===false || v.allowCache===false) return null
    return metadata(v)
  }catch{throw invalid()}
}
async function safeFile(file){
  const before=await lstat(file)
  if(!before.isFile() || before.nlink!==1 || !equalPath(await realpath(file),file)) throw missing()
  const h=await open(file,constants.O_RDONLY|(constants.O_NOFOLLOW||0))
  try {
    const after=await h.stat()
    if(!after.isFile() || after.nlink!==1 || before.dev!==after.dev || before.ino!==after.ino) throw missing()
    return h
  }catch(e){await h.close();throw e}
}
const fingerprint=async file=>{
  const s=await lstat(file,{bigint:true})
  if(!s.isFile() || s.nlink!==1n) throw missing()
  return `${s.dev}:${s.ino}:${s.size}:${s.mtimeNs}`
}
function namedPaths(id,root,sourceName,layout){
  if(typeof sourceName!=='string' || sourceName.length>300 || !['portrait','landscape'].includes(layout)) throw invalid()
  const stem=sourceName.normalize('NFKC').replace(/\.[^.]+$/,'')
    .replace(/[\\/:*?"<>|,.\p{C}]+/gu,'-').replace(/\s+/gu,' ').replace(/^[- ]+|[- ]+$/g,'') || '训练'
  const chars=Array.from(stem).slice(0,48),short=id.replaceAll('-','').slice(0,12)
  do{
    const label=chars.join('').trimEnd(),dir=join(root,`motion-export-${label}-${short}`)
    const name=`${label}-动作复盘-${layout==='portrait'?'竖版':'横版'}-${short}.mp4`,video=join(dir,name)
    if(!win || video.length<=240) return {dir,video,meta:join(dir,'metadata.json')}
    chars.pop()
  }while(chars.length)
  throw fail(400,'导出文件夹路径太长，请选择更短的本机路径')
}
export function exportStore(project=process.cwd()){
  const defaultRoot=resolve(project,'exports'),registry=resolve(project,'.local-media-library')
  const index=id=>{
    if(!uuid.test(id)) throw missing()
    return join(registry,id+'.json')
  }
  const paths=(id,root,registration)=>{
    if(typeof root!=='string' || !isAbsolute(root) || resolve(root)!==root) throw missing()
    if(registration.version===2) return namedPaths(id,root,registration.sourceName,registration.layout)
    if(registration.version!==undefined) throw missing()
    const dir=join(root,'motion-export-'+id)
    return {dir,video:join(dir,'video.mp4'),meta:join(dir,'metadata.json')}
  }
  async function readJSON(file){
    const h=await safeFile(file)
    try {
      if((await h.stat()).size>16384) throw missing()
      return JSON.parse(await h.readFile('utf8'))
    }catch{throw missing()}finally{await h.close()}
  }
  async function record(id){
    const registration=index(id)
    await safeDir(registry)
    const row=await readJSON(registration),p=paths(id,row.root,row)
    await safeDir(p.dir)
    if(row.video!==await fingerprint(p.video) || row.meta!==await fingerprint(p.meta)) throw missing()
    try {
      const m=await readJSON(p.meta),v=metadata(m,true)
      if(m.id!==id || m.localPath!==p.video || !Number.isSafeInteger(m.size) || m.size<1 ||
          typeof m.createdAt!=='string' || new Date(m.createdAt).toISOString()!==m.createdAt) throw missing()
      return {p,meta:{id,...v,size:m.size,createdAt:m.createdAt,localPath:p.video},file:p.video}
    }catch{throw missing()}
  }
  return {
    directory:defaultRoot,
    async resolveRecord(id){
      try{return await record(id)}catch(e){if(['ENOENT','ENOTDIR'].includes(e.code)) throw missing();throw e}
    },
    async save(out,meta,signal,root=defaultRoot){
      if(equalPath(defaultRoot,root)) await secureDirectory(root)
      else {
        const rel=relative(project,root)
        if(!isAbsolute(rel) && rel!=='..' && !rel.startsWith('..'+sep)) throw fail(400,'不能保存到项目发布目录')
        await safeDir(root)
      }
      await secureDirectory(registry)
      const naming={version:2,sourceName:meta.sourceName,layout:meta.layout}
      let id,p
      do{
        id=randomUUID();p=paths(id,root,naming)
      }while(await lstat(p.dir).then(()=>true,e=>{if(e.code==='ENOENT')return false;throw e}))
      const stage=await mkdtemp(join(root,'.motion-export-stage-'))
      const video=join(stage,basename(p.video)),sidecar=join(stage,'metadata.json'),reg=index(id)
      let registered=false,published=false
      try{
        await secureDirectory(stage)
        await copyFile(out,video,constants.COPYFILE_EXCL)
        if(!win) await chmod(video,0o600)
        const title=`${meta.sourceName.replace(/\.[^.]+$/,'') || meta.sourceName} · 动作复盘`
        const m={id,...metadata({...meta,title},true),size:(await lstat(out)).size,createdAt:new Date().toISOString(),localPath:p.video}
        await writeFile(sidecar,JSON.stringify(m),{flag:'wx',mode:0o600})
        const registration={...naming,root,video:await fingerprint(video),meta:await fingerprint(sidecar)}
        await writeFile(reg,JSON.stringify(registration),{flag:'wx',mode:0o600})
        registered=true
        await safeDir(root);signal.throwIfAborted()
        await rename(stage,p.dir)
        published=true
        return m
      }finally{
        if(!published){
          if(registered) await unlink(reg)
          await safeDir(stage)
          for(const file of [video,sidecar]) await unlink(file).catch(e=>{if(e.code!=='ENOENT')throw e})
          await rmdir(stage)
        }
      }
    },
    async list(){
      try{await safeDir(registry)}catch(e){if(e.code==='ENOENT') return [];throw e}
      const rows=[]
      for(const entry of await readdir(registry,{withFileTypes:true})){
        const id=entry.name.slice(0,-5)
        if(!entry.isFile() || !entry.name.endsWith('.json') || !uuid.test(id)) continue
        try{rows.push((await record(id)).meta)}catch(e){if(e.status!==404 && !['ENOENT','EACCES','EPERM','ENOTDIR','ENODEV'].includes(e.code)) throw e}
      }
      return rows.sort((a,b)=>b.createdAt.localeCompare(a.createdAt))
    },
    async remove(id){
      const {p}=await record(id)
      await safeDir(p.dir)
      await unlink(p.video);await unlink(p.meta)
      await rmdir(p.dir).catch(e=>{if(e.code!=='ENOTEMPTY') throw e})
      await unlink(index(id))
    },
    async download(id,req,res){
      const {meta:m,file}=await record(id),h=await safeFile(file)
      try {
        const {size}=await h.stat()
        if(size!==m.size) throw missing()
        let start=0,end=size-1,status=200
        const name=basename(file)==='video.mp4'?m.title.replace(/[\\/:*?"<>|]/g,'_')+'.mp4':basename(file)
        const disposition=new URLSearchParams(req.url.split('?')[1]).get('download')==='1'?'attachment':'inline'
        const encoded=encodeURIComponent(name).replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase())
        const headers={'Content-Type':'video/mp4','Content-Disposition':`${disposition}; filename="export-${id.slice(0,8)}.mp4"; filename*=UTF-8''${encoded}`,
          'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin','Accept-Ranges':'bytes'}
        if(req.headers.range!==undefined){
          const r=/^bytes=(\d*)-(\d*)$/i.exec(req.headers.range)
          if(r){start=r[1]?Number(r[1]):Math.max(0,size-Number(r[2]));end=r[1]&&r[2]?Math.min(Number(r[2]),end):end}
          if(!r || !(r[1]||r[2]) || start>end || start>=size){
            res.writeHead(416,{...headers,'Content-Range':`bytes */${size}`,'Content-Length':0});return res.end()
          }
          status=206;headers['Content-Range']=`bytes ${start}-${end}/${size}`
        }
        res.writeHead(status,{...headers,'Content-Length':end-start+1})
        if(req.method==='HEAD') return res.end()
        await pipeline(h.createReadStream({start,end}),res)
      }finally{await h.close()}
    }
  }
}
