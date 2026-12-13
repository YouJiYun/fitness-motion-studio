// Read-only audit: node --experimental-strip-types scripts/continuity-check.mjs <review.json.gz> <width> <height>
import {readFile} from 'node:fs/promises'
import {gunzipSync} from 'node:zlib'
import {chooseSide,measure,rejectSpikes} from '../src/engine.ts'
import {reconstruct} from '../src/occlusion.ts'
import {playbackFrame} from '../src/playback.ts'
const [file,ws,hs]=process.argv.slice(2),w=Number(ws),h=Number(hs)
if(!(w>0&&h>0))throw Error('Provide actual media width and height')
const {samples,settings}=JSON.parse(gunzipSync(await readFile(file))),side=chooseSide(samples)
const frames=reconstruct(rejectSpikes(samples),w,h,side,settings.exercise).map(s=>measure(s,w,h,settings.view,side))
const keys=['hip','knee','ankle','shoulder','elbow','trunk'],present=frames.filter(f=>f.interval!=null)
let longest=0,run=0,lo=0,hi=0
for(const [i,f] of frames.entries()){
 if(!i||f.interval!==frames[i-1].interval)run=0
 if(keys.every(k=>f.values[k]!=null)){if(++run>longest){longest=run;lo=frames[i-run+1].t;hi=f.t}}else run=0
}
let missing60Hz=0
for(let t=lo;t<=hi;t+=1/60){const f=playbackFrame(frames,t,w,h,settings.view,side,true);if(!f||keys.some(k=>f.values[k]==null))missing60Hz++}
console.log(JSON.stringify({total:samples.length,associated:present.length,available:Object.fromEntries(keys.map(k=>[k,present.filter(f=>f.values[k]!=null).length])),longest:[lo,hi,longest],missing60Hz}))
