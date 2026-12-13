// Optional real, audible 16:9 input: MEDIA_PLANES_CLIP=path (looped to 15s).
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdir,mkdtemp,rm} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {createServer as httpServer} from 'node:http'
import {chromium} from 'playwright-core'
import {createServer} from 'vite'
import {discoverFFmpeg} from './local-media-ffmpeg.mjs'
import {localMedia} from './local-media.mjs'

test('native planes: no video elements, straight alpha on decoded footage, 450 frames and original audio',async t=>{
  const ff=await discoverFFmpeg()
  if(!ff)return t.skip('No local FFmpeg')
  const run=args=>execFileSync(ff,['-loglevel','error',...args],{windowsHide:true,maxBuffer:5e6})
  const executablePath=process.env.CHROMIUM_PATH||(process.platform==='win32'?join(process.env['ProgramFiles(x86)'],'Microsoft','Edge','Application','msedge.exe'):undefined)
  await mkdir('test-results',{recursive:true})
  const dir=await mkdtemp(resolve('test-results','planes-')),source=join(dir,'input.mp4'),out=join(dir,'out.mp4')
  let browser,app,http
  try{
    const real=process.env.MEDIA_PLANES_CLIP
    run([...(real?['-stream_loop','-1','-i',real]:['-f','lavfi','-i','testsrc2=s=640x360:r=30','-f','lavfi','-i','sine=f=613:r=48000']),
      '-vf','scale=640:360','-t','15','-c:v','libx264','-preset','veryfast','-threads','4','-c:a','aac',source])
    app=await createServer({configFile:false,cacheDir:join(dir,'cache'),plugins:[localMedia(),{name:'fixture',configureServer(s){
      s.middlewares.use('/fixture',(_,r)=>{r.setHeader('content-type','text/html');r.end('<input type=file>')})
    }}],server:{middlewareMode:true,hmr:false,watch:null},logLevel:'error'})
    http=httpServer(app.middlewares);await new Promise(ok=>http.listen(0,'127.0.0.1',ok))
    browser=await chromium.launch({executablePath,args:['--autoplay-policy=no-user-gesture-required']})
    const page=await browser.newPage()
    await page.goto(`http://127.0.0.1:${http.address().port}/fixture`);await page.locator('input').setInputFiles(source)
    const result=await page.evaluate(async()=>{
      const {exportVideo}=await import('/src/video-export.ts'),{defaults,measure}=await import('/src/engine.ts')
      const {withTrunk}=await import('/src/trunk.ts')
      const points=Array.from({length:33},()=>({x:0,y:0,visibility:0}))
      for(const [i,x,y] of [[11,.55,.25],[13,.65,.38],[15,.7,.33],[23,.65,.5],[25,.75,.66],[27,.65,.85],[29,.62,.88],[31,.74,.88]])points[i]={x,y,visibility:1}
      const frames=Array.from({length:150},(_,i)=>withTrunk(measure({points,people:1,t:i/10},640,360,'side',0),640,360,0,null,null))
      const blob=document.querySelector('input').files[0],input={name:'test',blob,w:640,h:360,duration:15,settings:defaults,
        frames,reps:[],alerts:[],barPoints:Array.from({length:450},(_,i)=>({t:i/30,x:.25+i/1000,y:.5+.1*Math.sin(i/30)})),side:0}
      const create=document.createElement.bind(document)
      const fetch0=window.fetch
      window.fetch=(url,init)=>{if(url==='/api/export-video')window.uploaded=init.body;return fetch0(url,init)}
      let videos=0
      document.createElement=(tag,...args)=>{if(tag==='video'){videos++;throw Error('created video on planes path')}return create(tag,...args)}
      const proto=CanvasRenderingContext2D.prototype,read=proto.getImageData
      // Controlled soft and opaque marks inside the live renderer's transparent shot.
      proto.getImageData=function(x,y,w,h,...rest){
        this.fillStyle='#ff000080';this.fillRect(x+160,y+80,48,32)
        this.fillStyle='#000';this.fillRect(x+224,y+80,48,32)
        this.fillStyle='#fff';this.fillRect(x+288,y+80,48,32)
        this.fillStyle='#fff8';this.fillRect(x+352,y+80,48.5,32)
        return read.call(this,x,y,w,h,...rest)
      }
      const start=performance.now();let composeStart=0
      try{
        const r=await exportVideo(input,'landscape',new AbortController().signal,(p)=>{if(p===86)composeStart=performance.now()})
        const a=create('a');a.textContent='save';a.href=URL.createObjectURL(r.blob);a.download='result.mp4';document.body.append(a)
        return {detail:r.detail,videos,audio:r.audio,renderMs:Math.round(composeStart-start),totalMs:Math.round(performance.now()-start)}
      }finally{proto.getImageData=read;document.createElement=create;window.fetch=fetch0;window.legacy=()=>exportVideo({...input,duration:.5},'portrait',new AbortController().signal)}
    })
    assert.equal(result.videos,0);assert.equal(result.audio,true);assert.match(result.detail,/顺序合成/)
    const downloaded=page.waitForEvent('download');await page.getByText('save').click();await (await downloaded).saveAs(out)
    const alphaFile=join(dir,'alpha.webm'),maskDownload=page.waitForEvent('download')
    const fields=await page.evaluate(()=>{
      const a=document.createElement('a');a.href=URL.createObjectURL(window.uploaded.get('alpha'));a.download='mask.webm';a.click()
      return [...window.uploaded.keys()].sort()
    })
    assert.deepEqual(fields,['alpha','rendered','shot','source'])
    await (await maskDownload).saveAs(alphaFile)
    const luma=run(['-i',alphaFile,'-frames:v','1','-vf','extractplanes=y','-f','rawvideo','-'])
    for(const [x,y,level] of [[5,5,235],[139,278,16],[200,278,126],[264,278,235]])assert.ok(Math.abs(luma[y*1280+x]-level)<5)
    const hash=f=>run(['-i',f,'-map','0:a:0','-c','copy','-f','hash','-']).toString()
    assert.equal(hash(out),hash(source))
    const pcm=f=>run(['-i',f,'-map','0:a:0','-ar','8000','-ac','1','-f','s16le','-'])
    const sound=pcm(out);assert.ok(sound.some(b=>b));assert.deepEqual(sound,pcm(source))
    const frames=run(['-i',out,'-map','0:v:0','-f','framemd5','-']).toString()
    assert.equal(frames.match(/^0,/gm)?.length,450);assert.match(frames,/#tb 0: 1\/30/)
    const image=(file,filter)=>run(['-ss','2','-i',file,'-frames:v','1',...(filter?['-vf',filter]:[]),'-f','rawvideo','-pix_fmt','rgb24','-'])
    const orig=image(source,'scale=726:408'),end=image(out)
    // Shot (24,186) occupies 726×408. Compare 8×8 neighborhoods so that
    // codec quantization and input timestamps do not dominate edge results.
    const sample=(buf,stride,x,y,w=8)=>Array.from({length:3},(_,c)=>{
      let s=0;for(let i=0;i<w;i++)for(let j=0;j<8;j++)s+=buf[((y+j)*stride+x+i)*3+c];return s/(w*8)
    })
    for(const [x,a,color,w] of [[115,0,[0,0,0],8],[176,.5,[255,0,0],8],[240,1,[0,0,0],8],[304,1,[255,255,255],8],[400,.267,[255,255,255],1]]){
      const background=sample(orig,726,x,92,w),actual=sample(end,1280,24+x,186+92,w)
      const expected=background.map((b,i)=>b*(1-a)+color[i]*a)
      assert.ok(actual.every((v,i)=>Math.abs(v-expected[i])<24),`x=${x}: ${actual} vs ${expected}`)
    }
    const invalid=await page.evaluate(async()=>{
      const statuses=[],body=window.uploaded,post=async()=>{
        for(let i=0;i<20;i++){
          const r=await fetch('/api/export-video',{method:'POST',body})
          if(r.status!==429)return r
          await new Promise(ok=>setTimeout(ok,25))
        }
        throw Error('Previous test upload was not cleaned up')
      }
      for(const shot of ['{}','{"x":0,"y":0,"w":2,"h":"2"}','{"x":1278,"y":0,"w":4,"h":4}','x'.repeat(129)]){
        body.set('shot',shot);statuses.push((await post()).status)
      }
      body.set('shot','{"x":0,"y":0,"w":2,"h":2}');body.delete('alpha');statuses.push((await post()).status);window.uploaded=null
      return statuses
    })
    assert.deepEqual(invalid,[400,400,400,413,400])
    await page.route('**/api/media-capabilities',r=>r.fulfill({json:{exportVideo:true}}))
    const legacy=await page.evaluate(async()=>{const r=await window.legacy();return [r.ext,r.audio,r.detail]})
    assert.equal(legacy[0],'mp4');assert.equal(legacy[1],true);assert.match(legacy[2],/逐帧合成/)
    await page.route('**/api/media-capabilities',r=>r.fulfill({json:{exportVideo:false}}))
    let posts=0;await page.route('**/api/export-video',r=>{posts++;return r.abort()})
    const offline=await page.evaluate(async()=>{const r=await window.legacy();return [r.audio,r.detail]})
    assert.equal(posts,0);assert.equal(offline[0],true);assert.match(offline[1],/MediaRecorder 实时回退/)
    t.diagnostic(JSON.stringify(result))
  }finally{await browser?.close();if(http)await new Promise(ok=>http.close(ok));await app?.close();await rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:100})}
})
