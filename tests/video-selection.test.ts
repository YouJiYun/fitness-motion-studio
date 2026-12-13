import test from 'node:test'
import assert from 'node:assert/strict'
import {chooseSavedVideo,analyzedPose} from '../src/video-selection.ts'

test('restore the selected older review ahead of a more recent unanalysed upload',()=>{
  const entries=[{id:'later'},{id:'reviewed'}]
  assert.equal(chooseSavedVideo(entries,'reviewed'),entries[1])
  assert.equal(chooseSavedVideo(entries,'deleted'),entries[0])
  assert.equal(chooseSavedVideo([],null),undefined)
})
test('an original or a saved calibration without pose samples is not an analysed review',()=>{
  assert.equal(analyzedPose(undefined),false)
  assert.equal(analyzedPose([]),false)
  assert.equal(analyzedPose([{people:1,t:.1}]),true)
})
