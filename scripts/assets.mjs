import { cp, mkdir, stat, writeFile, rename } from 'node:fs/promises'
const base = new URL('../public/runtime/', import.meta.url)
await mkdir(base,{recursive:true})
await import('./wholebody.mjs')
for(const suffix of ['mjs','wasm'])await cp(new URL(`../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.${suffix}`,import.meta.url),new URL(`wholebody/ort-wasm-simd-threaded.${suffix}`,base))
await cp(new URL('../node_modules/@ffmpeg/core/dist/umd/',import.meta.url),new URL('ffmpeg/',base),{recursive:true})
await cp(new URL('../node_modules/@mediapipe/tasks-vision/wasm/',import.meta.url), new URL('wasm/',base), {recursive:true})
const model = new URL('pose_landmarker_full.task',base)
if (!(await stat(model).catch(()=>null))?.size) {
  const url = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task'
  const response = await fetch(url)
  if (!response.ok) throw new Error(`下载官方模型失败 (${response.status}): ${url}`)
  const temp = new URL('model.download',base)
  await writeFile(temp,new Uint8Array(await response.arrayBuffer()))
  await rename(temp,model)
}
