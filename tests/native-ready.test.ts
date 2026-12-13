import test from 'node:test'
import assert from 'node:assert/strict'
import {nativeReady} from '../src/native-ready.ts'

test('paused loadeddata draws the first frame without playback or presentation counters', () => {
  let draws = 0
  const video = {readyState:2, paused:true, videoWidth:640, videoHeight:360, duration:12,
    getVideoPlaybackQuality() { throw new Error('not a readiness signal') },
    ownerDocument:{createElement:()=>({getContext:()=>({drawImage:()=>{draws++}})})}}
  const check = () => nativeReady(video as unknown as HTMLVideoElement)
  assert.equal(check(), true)
  assert.equal(draws, 1)
  video.duration = Infinity
  assert.equal(check(), false)
  video.duration = 1
  video.readyState = 1
  assert.equal(check(), false)
  video.readyState = 2
  video.ownerDocument.createElement = () => { throw new Error('not drawable') }
  assert.equal(check(), false)
})
