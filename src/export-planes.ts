import {fps,type Rect} from './export-layout'
import {vp8Muxer} from './export-webm'

const config=(width:number,height:number):VideoEncoderConfig=>({codec:'vp8',width,height,framerate:fps,bitrate:4_000_000,latencyMode:'realtime'})
export async function supportsPlanes(width:number,height:number){
  return typeof VideoEncoder!=='undefined'&&typeof VideoFrame!=='undefined'&&
    !!(await VideoEncoder.isConfigSupported(config(width,height)).catch(()=>null))?.supported
}

export async function encodePlanes(canvas:HTMLCanvasElement,shot:Rect,count:number,draw:(i:number)=>void,signal:AbortSignal){
  const {width,height}=canvas,ctx=canvas.getContext('2d')!,n=width*height
  // The HUD is opaque outside the shot. VP8 carries studio-range luma:
  // black = transparent, white = opaque; neutral chroma never changes.
  const matte=new Uint8Array(n*3/2).fill(128);matte.fill(235,0,n)
  const levels=Uint8Array.from({length:256},(_,a)=>16+Math.round(219*a/255))
  const mux=[vp8Muxer(width,height,count),vp8Muxer(width,height,count)]
  let failure:Error|undefined
  const seen=[0,0],enc=mux.map((m,j)=>new VideoEncoder({
    output:c=>{try{m.add(c);seen[j]++}catch(e){failure=e as Error}},error:e=>{failure=e}
  }))
  const close=()=>enc.forEach(e=>{if(e.state!=='closed')e.close()})
  signal.addEventListener('abort',close,{once:true})
  try{
    enc.forEach(e=>e.configure(config(width,height)))
    for(let i=0;i<count;i++){
      signal.throwIfAborted();if(failure)throw failure
      draw(i)
      // Canvas readback supplies straight (unpremultiplied) RGB. Make it
      // opaque BEFORE VideoFrame conversion, otherwise soft edges darken twice.
      const pixels=ctx.getImageData(shot.x,shot.y,shot.w,shot.h),p=new Uint32Array(pixels.data.buffer)
      // VP8 shares chroma across a 2×2 block. Extend visible color into
      // transparent neighbors so thin colored strokes don't turn gray.
      for(let y=0;y<shot.h;y+=2){
        let k=y*shot.w,d=(shot.y+y)*width+shot.x
        for(let x=0;x<shot.w;x+=2,k+=2,d+=2){
          const j=k+shot.w,a=p[k],b=p[k+1],c=p[j],e=p[j+1]
          const nearest=Math.max(a,b,c,e)
          matte[d]=levels[a>>>24];matte[d+1]=levels[b>>>24]
          matte[d+width]=levels[c>>>24];matte[d+width+1]=levels[e>>>24]
          p[k]=(a||nearest)|0xff000000;p[k+1]=(b||nearest)|0xff000000
          p[j]=(c||nearest)|0xff000000;p[j+1]=(e||nearest)|0xff000000
        }
      }
      ctx.putImageData(pixels,shot.x,shot.y)
      const timestamp=Math.round(i*1e6/fps),timing={timestamp,duration:Math.round((i+1)*1e6/fps)-timestamp}
      const submit=(j:number,frame:VideoFrame)=>{try{enc[j].encode(frame,{keyFrame:i%60===0})}finally{frame.close()}}
      submit(0,new VideoFrame(canvas,timing))
      submit(1,new VideoFrame(matte,{...timing,format:'I420',codedWidth:width,codedHeight:height,
        colorSpace:{matrix:'bt709',primaries:'bt709',transfer:'bt709',fullRange:false}}))
      if(enc.some(e=>e.encodeQueueSize>=6))await Promise.all(enc.map(e=>e.flush()))
    }
    await Promise.all(enc.map(e=>e.flush()));if(failure)throw failure
    if(seen.some(v=>v!==count))throw Error('叠加层编码帧数不符')
    return mux.map(m=>m.finish())
  }finally{signal.removeEventListener('abort',close);close()}
}
