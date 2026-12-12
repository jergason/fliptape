import { test } from 'node:test'
import assert from 'node:assert/strict'
import { prepare, reverse } from '../src/clip.ts'

test('reverses sample order without changing pitch, length or the original', () => {
  const original = { samples: Float32Array.of(.25, .5, -.75, 1), rate: 48000 }
  const backward = reverse(original)
  assert.deepEqual([...backward.samples], [1, -.75, .5, .25])
  assert.deepEqual([...original.samples], [.25, .5, -.75, 1])
  assert.equal(backward.rate, 48000)
  assert.deepEqual(reverse(backward), original)
})

test('trims both ends with breathing room and keeps internal pauses', () => {
  const samples = new Float32Array(2000).fill(.1, 500, 600).fill(-.15, 1100, 1200)
  const clip = prepare(samples, 1000)
  assert.equal(clip.samples.length, 940)
  assert.ok(clip.samples[120] > .5)
  assert.equal(clip.samples[400], 0)
  assert.ok(clip.samples[819] < -.9)
})

test('rejects silence, empty takes and isolated clicks', () => {
  for (const samples of [new Float32Array(0), new Float32Array(44100), Float32Array.of(.9)]) {
    assert.throws(() => prepare(samples, 44100), /Too quiet/)
  }
})
