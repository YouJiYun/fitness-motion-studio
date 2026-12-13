import {createReadStream} from 'node:fs'
import {lstat,mkdtemp,realpath,rm,stat} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {pipeline} from 'node:stream/promises'
import {convert,discoverFFmpeg,inspectExport} from './local-media-ffmpeg.mjs'
import {fail,upload} from './local-media-upload.mjs'
import {exportStore,persistence,secureDirectory} from './local-media-storage.mjs'
import {createExportTargets,isExportTargetRoute} from './export-targets.mjs'

const root=resolve('node_modules','.local-media-private')
const paths=new Set(['/api/local-transcode','/api/export-video','/api/media-capabilities'])
let inUse=false,aclReady

async function privateDir() {
  if(!aclReady) aclReady=secureDirectory(root).catch(e=>{aclReady=undefined;throw e})
  await aclReady
  if(!(await lstat(root)).isDirectory() || await realpath(root)!==root) throw Error('Invalid media workspace')
  return mkdtemp(join(root,`job-${process.pid}-`))
}
function sameOrigin(req) {
  const socket=req.socket
  if(!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(socket.remoteAddress)) return false
  const authority=req.headers.host || ''
  if(!/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/i.test(authority)) return false
  let url
  try {url=new URL(`${socket.encrypted?'https':'http'}://${authority}`)} catch {return false}
  if(Number(url.port || (socket.encrypted?443:80))!==socket.localPort) return false
  const site=req.headers['sec-fetch-site'], origin=req.headers.origin
  const read=req.method==='GET'||req.method==='HEAD'
  if(site && site!=='same-origin' && !(site==='none' && read)) return false
  return origin===url.origin || (!origin && read)
}
function json(res,status,body) {
  if(res.headersSent || res.destroyed) return
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin'})
  res.end(JSON.stringify(body))
}
function secretPath(path){
  return /(?:^|[\\/])(?:exports|\.local-media-(?:private|library)|\.?motion-export-[^\\/]*|motionatlas[\\/]export-targets|@fs)(?:[. ]*(?:[\\/:?#]|$))/i.test(path)
}
async function blocked(raw,project){
  let path=raw
  try{
    while(/%[a-f\d]{2}/i.test(path)){const decoded=decodeURIComponent(path);if(decoded===path)break;path=decoded}
  }catch{return true}
  if(secretPath(path) || /[\\\0:]/.test(path) || path.split('/').includes('..')) return true
  for(const base of [project,join(project,'public'),join(project,'dist')]){
    const full=resolve(join(base,path))
    try {
      const actual=await realpath(full)
      if(secretPath(actual) || (process.platform==='win32'?actual.toLowerCase()!==full.toLowerCase():actual!==full))return true
    }
    catch(e){if(e.code!=='ENOENT' && e.code!=='ENOTDIR') return true}
  }
  return false
}
export function createMediaMiddleware(project=process.cwd()){
 const store=exportStore(project)
 const targets=createExportTargets(project,{resolveRecord:store.resolveRecord})
 return async function(req,res,next) {
  const path=req.url.split('?')[0]
  const library=path==='/api/exports' || path.startsWith('/api/exports/')
  const config=isExportTargetRoute(path)
  if(!library&&!config&&!paths.has(path)){
    if(await blocked(path,project)) return json(res,403,{error:'私有媒体目录禁止静态访问'})
    return next()
  }
  if(!sameOrigin(req)) return json(res,403,{error:'媒体服务仅允许本机同源请求'})
  if(library || config) {
    try{
      if(config && await targets.handle(req,res,path)) return
      if(path==='/api/exports'){
        if(req.method!=='GET') throw fail(405,'不支持的 HTTP 方法')
        return json(res,200,{directory:await targets.getConfiguredDirectory(),items:await store.list()})
      }
      const match=/^\/api\/exports\/([^/]+)(\/file)?$/.exec(path)
      if(!match) throw fail(404,'未找到成品')
      if(!match[2]&&req.method==='GET')return json(res,200,(await store.resolveRecord(match[1])).meta)
      if(match[2] && ['GET','HEAD'].includes(req.method)) return await store.download(match[1],req,res)
      if(!match[2] && req.method==='DELETE'){await store.remove(match[1]);res.writeHead(204,{'Cache-Control':'no-store'});return res.end()}
      throw fail(405,'不支持的 HTTP 方法')
    }catch(e){return json(res,e.status || (e.code==='ENOENT'?404:500),{error:e.status?e.message:'成品不可用'})}
  }
  const caps=path==='/api/media-capabilities'
  if(req.method!==(caps?'GET':'POST')) return json(res,405,{error:'不支持的 HTTP 方法'})
  if(caps) {
    const available=!!await discoverFFmpeg()
    return json(res,200,{nativeTranscode:available,exportVideo:available,overlayPlanes:available?1:0})
  }
  if(inUse) return json(res,429,{error:'本机媒体任务正在运行'})
  inUse=true
  const ctrl=new AbortController()
  const cancel=()=>{if(!res.writableFinished) ctrl.abort(fail(499,'客户端已断开'))}
  res.once('close',cancel);req.once('aborted',cancel)
  const timer=setTimeout(()=>{
    const e=fail(504,'本机媒体任务超时')
    ctrl.abort(e);json(res,e.status,{error:e.message})
    if(!req.complete) res.once('finish',()=>req.destroy())
  },240000).unref()
  let dir
  try {
    const meta=path==='/api/export-video' && persistence(req.headers)
    const target=meta && await targets.getDirectory()
    const bin=await discoverFFmpeg()
    if(!bin) throw fail(503,'未找到支持安全文件描述符输入的本机 FFmpeg，可设置 LOCAL_MEDIA_FFMPEG 后重启服务')
    ctrl.signal.throwIfAborted()
    dir=await privateDir()
    const files=await upload(req,dir,path==='/api/export-video',ctrl.signal)
    const out=await convert(bin,files,dir,ctrl.signal)
    ctrl.signal.throwIfAborted()
    const record=meta && await store.save(out,{...meta,...await inspectExport(bin,out,ctrl.signal)},ctrl.signal,target)
    res.writeHead(200,{'Content-Type':'video/mp4','Content-Length':(await stat(out)).size,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...(record?{'X-Export-Id':record.id}:{})})
    await pipeline(createReadStream(out),res,{signal:ctrl.signal})
  } catch(e) {
    json(res,e.status || 500,{error:e.status?e.message:'本机媒体服务无法读写或处理文件'})
  } finally {
    clearTimeout(timer);req.off('aborted',cancel);res.off('close',cancel)
    try {if(dir) await rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:100})}
    finally {inUse=false}
  }
 }
}
export const mediaMiddleware=createMediaMiddleware()
export const localMedia=()=>({
  name:'loopback-native-media',
  configureServer(server){server.middlewares.use(createMediaMiddleware(server.config.root))},
  configurePreviewServer(server){server.middlewares.use(createMediaMiddleware(server.config.root))}
})
