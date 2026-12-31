import assert from 'node:assert/strict'
import { test } from 'node:test'
import { baoPicture } from '../src/bao'

test('Bao changes at the agreed times in Singapore', () => {
  for (const [time, picture] of [
    ['00:00', 'bao-night'], ['04:59', 'bao-night'],
    ['05:00', 'bao-morning'], ['10:59', 'bao-morning'],
    ['11:00', 'bao'], ['13:59', 'bao'],
    ['14:00', 'bao-afternoon'], ['17:59', 'bao-afternoon'],
    ['18:00', 'bao-dinner'], ['21:59', 'bao-dinner'],
    ['22:00', 'bao-night'], ['23:59', 'bao-night'],
  ])
    assert.equal(baoPicture(new Date(`2028-01-28T${time}:30+08:00`)), `/${picture}.webp`, time)
})
