import * as ort from 'onnxruntime-web/wasm'
ort.env.wasm.numThreads=1
ort.env.wasm.wasmPaths=self.location.origin+'/runtime/wholebody/'
let session:Promise<ort.InferenceSession>|undefined
self.onmessage=async({data}:{data:{rgba:Uint8ClampedArray}})=>{
  try{
    session??=ort.InferenceSession.create('/runtime/wholebody/end2end.onnx',{executionProviders:['wasm']})
    const net=await session,n=192*256,tensor=new Float32Array(3*n)
    for(let i=0;i<n;i++)for(let c=0;c<3;c++)tensor[c*n+i]=(data.rgba[4*i+c]-[123.675,116.28,103.53][c])/[58.395,57.12,57.375][c]
    const input=new ort.Tensor('float32',tensor,[1,3,256,192])
    const result=await net.run({[net.inputNames[0]]:input});input.dispose()
    const read=(len:number)=>{
      const out=Object.values(result).find(v=>v.dims.join(',')===`1,133,${len}`);if(!out)throw Error('模型输出不是双轴 133 点 SimCC')
      const v=out.data as Float32Array
      return Array.from({length:133},(_,j)=>{let ix=0;for(let i=1;i<len;i++)if(v[j*len+i]>v[j*len+ix])ix=i;return [ix/len,v[j*len+ix]]})
    }
    const x=read(384),y=read(512);self.postMessage({points:x.map(([px,c],i)=>[px,y[i][0],Math.min(c,y[i][1])])});Object.values(result).forEach(v=>v.dispose())
  }catch(e){self.postMessage({error:e instanceof Error?e.message:String(e)})}
}
