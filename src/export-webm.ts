// Finite EBML Info/Tracks/Clusters; Segment is streamable (unknown length).
const bytes=(...n:number[])=>Uint8Array.from(n)
function uint(n:number){
  const data:number[]=[]
  do{data.unshift(n%256);n=Math.floor(n/256)}while(n)
  return Uint8Array.from(data)
}
function size(n:number){
  let w=1
  while(n>=2**(7*w)-1)w++
  const a=new Uint8Array(w)
  for(let i=w-1;i>=0;i--){a[i]=n%256;n=Math.floor(n/256)}
  a[0]|=1<<(8-w)
  return a
}
function el(id:number,...parts:BlobPart[]){
  const body=new Blob(parts)
  return new Blob([uint(id),size(body.size),body])
}
const num=(id:number,n:number)=>el(id,uint(n))
function float64(v:number){
  const a=new ArrayBuffer(8);new DataView(a).setFloat64(0,v);return a
}
export function vp8Muxer(width:number,height:number,count:number){
  const clusters:Blob[]=[], blocks:Blob[]=[]
  let base=0
  function flush(){if(blocks.length)clusters.push(el(0x1f43b675,num(0xe7,base),...blocks.splice(0)))}
  return {
    add(c:EncodedVideoChunk){
      const t=Math.round(c.timestamp/1000)
      if(c.type==='key'){flush();base=t}
      const d=t-base
      if(d<0||d>32767)throw Error('编码时间戳不连续')
      const payload=new Uint8Array(c.byteLength);c.copyTo(payload)
      blocks.push(el(0xa3,bytes(0x81,d>>8,d&255,c.type==='key'?128:0),payload))
    },
    finish(){
      flush()
      const ebml=el(0x1a45dfa3,num(0x4286,1),num(0x42f7,1),num(0x42f2,4),num(0x42f3,8),el(0x4282,'webm'),num(0x4287,2),num(0x4285,2))
      const info=el(0x1549a966,num(0x2ad7b1,1e6),el(0x4d80,'Motion Atlas'),el(0x5741,'Motion Atlas'),el(0x4489,float64(count*1000/30)))
      const track=el(0xae,num(0xd7,1),num(0x73c5,1),num(0x83,1),num(0x23e383,33333333),el(0x86,'V_VP8'),el(0xe0,num(0xb0,width),num(0xba,height)))
      return new Blob([ebml,uint(0x18538067),bytes(0xff),info,el(0x1654ae6b,track),...clusters],{type:'video/webm'})
    }
  }
}
