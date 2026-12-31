import assert from 'node:assert/strict'
import { test } from 'node:test'
import { baoPicture } from '../src/bao'
import { blankEntry } from '../src/diary'
import { baoMessage } from '../src/Views'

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

test('Bao says Claude’s line, unless he is kept quiet or it is a birthday', () => {
  const day = '2028-01-27'
  const prefs = { name: 'Mei', birthday: '01-28', quiet: false }
  const meals = [{ ...blankEntry(day), name: 'Fish soup' }]
  assert.equal(baoMessage(meals, prefs, day, 'Soup day!'), 'Soup day!')
  assert.equal(baoMessage([], prefs, day, 'Soup day!'), 'Soup day!')
  assert.equal(baoMessage(meals, prefs, day), 'First bite logged. Looking good!')
  assert.equal(baoMessage(meals, { ...prefs, quiet: true }, day, 'Soup day!'), 'I’m here if you need me.')
  assert.match(baoMessage(meals, prefs, '2028-01-28', 'Soup day!'), /Happy birthday, Mei/)
})
