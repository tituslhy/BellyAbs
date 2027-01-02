import assert from 'node:assert/strict'
import { test } from 'node:test'
import { baoPicture } from '../src/bao'
import { blankEntry, type Feeling } from '../src/diary'
import { kowPicture } from '../src/kow'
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
    assert.equal(baoPicture(new Date(`2028-07-14T${time}:30+08:00`)), `/${picture}.webp`, time)
})

test('Har Kow changes at the same hours as Bao', () => {
  for (const [time, outfit] of [
    ['04:59', '-night'], ['05:00', '-morning'], ['11:00', '-lunch'], ['14:00', ''], ['18:00', '-evening'], ['22:00', '-night'],
  ])
    assert.equal(kowPicture(new Date(`2028-07-14T${time}:30+08:00`)), `/har-kow${outfit}.webp`, time)
})

test('Bao says Claude’s line, unless he is kept quiet or it is a birthday', () => {
  const day = '2028-07-13'
  const prefs = { name: 'Mei', birthday: '07-14', quiet: false }
  const meals = [{ ...blankEntry(day), name: 'Fish soup' }]
  assert.equal(baoMessage(meals, prefs, day, 'Soup day!'), 'Soup day!')
  assert.equal(baoMessage([], prefs, day, 'Soup day!'), 'Soup day!')
  assert.equal(baoMessage(meals, prefs, day), 'First bite logged. Looking good!')
  assert.equal(baoMessage(meals, { ...prefs, quiet: true }, day, 'Soup day!'), 'I’m here if you need me.')
  assert.match(baoMessage(meals, prefs, '2028-07-14', 'Soup day!'), /Happy birthday, Mei/)
})

const cough: Feeling = {
  id: 'cough', name: 'Cough', type: 'cold', level: 'meh', date: '2028-07-10', time: null, last_day: '2028-07-12',
  over: false, medicine: '', doctor: null, mc_days: null, note: '',
}

test('Bao is poorly while something is going on, at any hour', () => {
  assert.equal(baoPicture(new Date('2028-07-14T09:00:00+08:00'), true), '/bao-unwell.webp')
  assert.equal(baoPicture(new Date('2028-07-14T23:00:00+08:00'), true), '/bao-unwell.webp')
})

test('Bao asks about it once a day, after quiet, a birthday and Claude’s line', () => {
  const prefs = { name: 'Mei', birthday: '07-14', quiet: false }
  const meals = [{ ...blankEntry('2028-07-13'), name: 'Xiao long bao' }]
  const says = (day: string, more = {}, feeling = cough, line?: string) => baoMessage(meals, { ...prefs, ...more }, day, line, [feeling])
  assert.equal(says('2028-07-13'), 'Any news on the cough? I kept your blanket warm.')
  assert.equal(says('2028-07-13', {}, { ...cough, last_day: '2028-07-13' }), 'Rest up. I’ll stay right here with the soup.')
  assert.equal(says('2028-07-13', {}, { ...cough, name: 'A very long way of saying that my whole back hurts' }), 'Feeling any better today? I kept your blanket warm.')
  assert.equal(says('2028-07-13', {}, cough, 'Soup day!'), 'Soup day!')
  assert.equal(says('2028-07-13', { quiet: true }), 'I’m here if you need me.')
  assert.match(says('2028-07-14'), /Happy birthday/)
  // A week without an answer, so he lets it be.
  assert.match(says('2028-07-20'), /my cousins/)
})
