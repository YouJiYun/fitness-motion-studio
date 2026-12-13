import assert from 'node:assert/strict'
import test from 'node:test'
import {heldRow,mergeRows,subjectKey} from '../src/detail-timing.ts'
const evidence=(t:number)=>({t,points:[{x:.5,y:.6,visibility:.8}]})
test('保留整张采样证据，而非使用未来样本；缺失或大间断不跨越',()=>{
 const rows=[evidence(.2),evidence(.4),{t:.6,points:[]},evidence(2)]
 assert.equal(heldRow(rows,.13),undefined);assert.equal(heldRow(rows,.32)?.t,.2)
 assert.equal(heldRow(rows,.61),undefined);assert.equal(heldRow(rows,2.4),undefined)
})
test('短段替换不保留失败区间旧点，不更改区间外行；选框键与全画面键分离',()=>{
 const old=[evidence(0),evidence(.2),evidence(.4),evidence(1)]
 const fresh=[evidence(.2),{t:.25,points:[]}]
 assert.deepEqual(mergeRows(old,fresh,.2,.6),[old[0],...fresh,old[3]])
 assert.notEqual(subjectKey({x:0,y:0,w:.5,h:1}),subjectKey({x:.5,y:0,w:.5,h:1}))
})
