import assert from 'node:assert/strict'
import test from 'node:test'
import {measure,rejectSpikes,type Sample} from '../src/engine.ts'
import {descent} from '../src/sync.ts'
function raw():Sample{const points=Array.from({length:33},()=>({x:0,y:0,visibility:0}));for(const [i,x,y] of [[11,70,20],[23,70,50],[25,70,75],[27,70,100],[29,65,105],[31,85,105]])points[i]={x:x/200,y:y/140,visibility:1};return {points,t:0,people:1}}
test('踝内夹角用踝到前脚尖，不用鞋底平行线；屈膝前移时角度变小',()=>{const s=raw(),expected=90+Math.atan2(5,15)*180/Math.PI;assert.ok(Math.abs(measure(s,200,140,'side',0).values.ankle!-expected)<.01);s.points[25].x+=.125;assert.ok(Math.abs(measure(s,200,140,'side',0).values.ankle!-(expected-45))<.01);s.points[29].visibility=0;assert.equal(measure(s,200,140,'side',0).values.ankle,null)})
test('拒绝一次性跳点但不改原数据',()=>{const s=[raw(),raw(),raw()];s.forEach((z,i)=>z.t=i*.03);s[1].points[25].x+=.2;assert.equal(rejectSpikes(s)[1].points[25].visibility,0);assert.equal(s[1].points[25].visibility,1)})
test('阶段差来自同一帧；硬拉、不完整及关节断点不比较',()=>{const f=Array.from({length:11},(_,i)=>{const s=measure(raw(),200,140,'side',0);s.t=i/10;s.values.hip=180-i*7;s.values.knee=180-i*6;s.values.ankle=100-Math.max(0,i-2)*2;return s});const r={start:0,turn:1,end:2,manual:true,complete:true};const v=descent(f,r,'squat','side')!;assert.equal(v.peak.t,.2);assert.equal(v.peak.gap,20);assert.equal(descent(f,r,'deadlift','side'),null);assert.equal(descent(f,{...r,complete:false},'squat','side'),null);f[5].values.ankle=null;assert.equal(descent(f,r,'squat','side'),null)})
