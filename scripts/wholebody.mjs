import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {mkdtemp,readFile,rm,stat} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {mkdir} from 'node:fs/promises'
const dir=fileURLToPath(new URL('../public/runtime/wholebody/',import.meta.url))
await mkdir(dir,{recursive:true})
if(!(await stat(join(dir,'end2end.onnx')).catch(()=>null))?.size){
  const tmp=await mkdtemp(join(tmpdir(),'hengdong-model-')),zip=join(tmp,'rtmw.zip')
  try{
    execFileSync('curl',['-fLsS','--retry','2','https://download.openmmlab.com/mmpose/v1/projects/rtmw/onnx_sdk/rtmw-dw-m-s_simcc-cocktail14_270e-256x192_20231122.zip','-o',zip])
    if(createHash('sha256').update(await readFile(zip)).digest('hex')!=='a5c2bcd897a654e99df2e04e2a24724aea79f668d4d2a44f9146063ddccc27a3')throw Error('精细模型校验失败')
    execFileSync('tar',['-xf',zip,'-C',dir,'end2end.onnx'])
  }finally{await rm(zip,{force:true});await rm(tmp,{recursive:true,force:true})}
}
