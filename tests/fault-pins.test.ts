import assert from 'node:assert/strict'
import test from 'node:test'
import {faultPins,activatePeak} from '../src/fault-pins.ts'
import type {MotionAlert} from '../src/alerts.ts'
import type {Frame} from '../src/engine.ts'
const item={id:'peak',code:'squat-depth',joint:'膝 / 髋',phase:'底部',level:'notice',start:.95,peak:1,end:1.05,value:112,unit:'°',evidence:'膝 112°',rule:'深度偏浅',hint:'回看底部',samples:3,rep:1} satisfies MotionAlert
const f={t:1,people:1,points:[],quality:'可见',values:{knee:112,hip:90,elbow:null,trunk:20,ankle:101,depth:-.18,shoulder:null,width:null,offset:null}} satisfies Frame
test('故障区间和峰值采用同一绝对时间，关节点定位到其实际曲线',()=>{const [p]=faultPins([item],[f],['hip','knee','ankle'],2);assert.deepEqual([p.start,p.x,p.end],[285,300,315]);assert.equal(p.y,94-112*.43);assert.equal(p.alert.peak,1)})
test('非当前组三关节或无临近证据，峰值保留在提醒轨道',()=>{assert.equal(faultPins([item],[f],['elbow'],2)[0].y,9);assert.equal(faultPins([{...item,joint:'背部体表'}],[f],['hip','knee','ankle'],2)[0].y,9);assert.equal(faultPins([item],[{...f,t:.6}],['knee'],2)[0].y,9)})
test('鼠标、空格和回车只跳到证据峰值，不冒泡触发父曲线的第二次定位',()=>{const times:number[]=[];let stopped=0;for(const key of [undefined,' ','Enter','Tab'])activatePeak({key,stopPropagation:()=>stopped++,preventDefault:()=>{}},10.777,t=>times.push(t));assert.deepEqual(times,[10.777,10.777,10.777]);assert.equal(stopped,3)})
