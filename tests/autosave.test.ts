import assert from 'node:assert/strict'
import { test } from 'node:test'
import { autosave } from '../src/autosave'

const settle = () => new Promise((done) => setImmediate(done))

test('typing is saved once, a moment after it stops', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const saved: string[] = []
  const states: string[] = []
  const saver = autosave(async (name: string) => void saved.push(name), (state) => states.push(state), 600)
  for (const name of ['M', 'Me', 'Mei']) {
    saver.change(name)
    t.mock.timers.tick(500)
  }
  assert.deepEqual(saved, [])
  t.mock.timers.tick(100)
  await settle()
  assert.deepEqual(saved, ['Mei'])
  assert.deepEqual(states, ['saving', 'saved'])
})

test('leaving the page saves at once, and only what is waiting', async () => {
  const saved: string[] = []
  const saver = autosave(async (name: string) => void saved.push(name), () => {})
  await saver.flush()
  saver.change('Mei')
  await saver.flush()
  await saver.flush()
  assert.deepEqual(saved, ['Mei'])
})

test('a slow save can’t land after a newer one', async () => {
  const saved: string[] = []
  let finish = () => {}
  const slow = new Promise<void>((done) => { finish = done })
  const saver = autosave(async (name: string) => {
    if (name === 'old') await slow
    saved.push(name)
  }, () => {})
  saver.change('old')
  void saver.flush()
  saver.change('new')
  const last = saver.flush()
  finish()
  await last
  assert.deepEqual(saved, ['old', 'new'])
})

test('a failed save is reported, and the next one still goes', async () => {
  const states: string[] = []
  let down = true
  const saver = autosave(async () => { if (down) throw new Error('offline') }, (state) => states.push(state))
  saver.change('Mei')
  await saver.flush()
  down = false
  saver.change('Mei')
  await saver.flush()
  assert.deepEqual(states, ['saving', 'failed', 'saving', 'saved'])
})
