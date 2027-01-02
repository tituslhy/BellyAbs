import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Diary, Feeling } from '../src/diary'
import {
  aboutKcal, baoIsLifting, builtInLines, coachSays, grid, keepTurn, mostWorked, readTurns, singaporeDay, type TrainingState,
  type Turns,
} from '../src/training'

const today = '2027-03-15'
const diary: Diary = { entries: [], favourites: [], preferences: { name: '', birthday: '', quiet: false }, feelings: [] }
const cough: Feeling = {
  id: 'cough', name: 'Cough', type: 'cold', level: 'mild', date: today, time: null, last_day: today,
  over: false, medicine: '', doctor: null, mc_days: null, note: '',
}
type Workout = Exclude<TrainingState, string>['workouts'][number]
const workout = (date: string, areas: string[] = [], type: Workout['type'] = 'gym'): Workout =>
  ({ date, type, minutes_actual: 15, knee: null, areas, moves: [] })
const dad = (days: number | null, workouts: Workout[] = [], more: object = {}) =>
  ({ days, today, workouts, earlier: [] as Workout[], ...more })
const said = (changes: Partial<Diary> = {}, training: TrainingState = dad(null), day = today, turns: Turns = {}) =>
  coachSays({ ...diary, ...changes }, day, training, turns).line
const firstOf = (group: keyof typeof builtInLines) => builtInLines[group][0]

test('the first situation that fits chooses the line', () => {
  const cases: [number | null, keyof typeof builtInLines][] = [
    [null, 'first'], [0, 'trained'], [1, 'resting'], [3, 'resting'], [4, 'nudge'], [9, 'nudge'], [10, 'welcome'], [90, 'welcome'],
  ]
  for (const [days, group] of cases) assert.equal(said({}, dad(days)), firstOf(group), `${days} days`)
})

test('being unwell always beats the other built-in lines, and a gap is never mentioned', () => {
  const states: TrainingState[] = [dad(null), dad(0), dad(2), dad(6), dad(40), 'offline', 'loading', 'setup', 'error']
  for (const state of states) assert.equal(said({ feelings: [cough] }, state), firstOf('unwell'))
  // No line about the gap on any day of a bout, whatever its turn.
  for (const at of [0, 1, 2, 3]) for (let days = 4; days < 30; days++) {
    const line = said({ feelings: [cough] }, dad(days), today, { unwell: { day: '2027-03-01', at } })
    assert.ok(builtInLines.unwell.includes(line))
  }
})

test('unwell means going on now, or there in the last 2 days, and a check-up is neither', () => {
  const over = (last_day: string) => [{ ...cough, date: '2027-03-01', last_day, over: true }]
  assert.equal(said({ feelings: over('2027-03-13') }, dad(6)), firstOf('unwell'))
  assert.equal(said({ feelings: over('2027-03-12') }, dad(6)), firstOf('nudge'))
  assert.equal(said({ feelings: [{ ...cough, date: '2027-03-05', last_day: '2027-03-05' }] }, dad(6)), firstOf('unwell'))
  assert.equal(said({ feelings: [{ ...cough, type: 'checkup' }] }, dad(6)), firstOf('nudge'))
})

test('Claude’s line wins over the built-in ones, unless something physical was logged after it', () => {
  const left = { coachLines: { [today]: 'Claude’s line.' }, feelings: [cough] }
  assert.equal(said(left), 'Claude’s line.')
  assert.equal(said({ ...left, newerThanCoach: { [today]: ['cough'] } }), firstOf('unwell'))
  assert.equal(said({ ...left, newerThanCoach: { [today]: ['cough'] } }, 'offline'), firstOf('unwell'))
  // Yesterday's line being overtaken says nothing about today's.
  assert.equal(said({ ...left, newerThanCoach: { '2027-03-14': ['cough'] } }), 'Claude’s line.')
  // An old bout written down late isn't being unwell.
  const old = { ...cough, date: '2027-02-01', last_day: '2027-02-02', over: true }
  assert.equal(said({ ...left, feelings: [old], newerThanCoach: { [today]: ['cough'] } }), 'Claude’s line.')
})

test('quiet, a birthday and unread feelings keep him to himself', () => {
  for (const preferences of [{ ...diary.preferences, quiet: true }, { ...diary.preferences, birthday: today.slice(5) }]) {
    const line = said({ preferences, coachLines: { [today]: 'Claude’s line.' }, feelings: [cough] }, dad(20))
    assert.equal(line, 'I’m here when you’re ready.')
  }
  assert.equal(said({ feelings: undefined }, dad(20)), 'I’m here when you’re ready.')
  assert.match(said({}, 'offline'), /online/)
})

test('days are counted by the date in Singapore', () => {
  assert.equal(singaporeDay(new Date('2027-03-15T15:59:00Z')), '2027-03-15')
  assert.equal(singaporeDay(new Date('2027-03-15T16:00:00Z')), '2027-03-16')
  // Dad Band answered just before midnight there. A minute later it is a day more.
  assert.equal(said({}, dad(3), '2027-03-15'), firstOf('resting'))
  assert.equal(said({}, dad(3), '2027-03-16'), firstOf('nudge'))
})

test('a line stays for the day, and comes round again only after the rest of its group', () => {
  const seen: string[] = []
  const turns: Turns = {}
  for (let i = 0; i < 5; i++) {
    const day = `2027-03-${15 + i}`
    const first = coachSays(diary, day, dad(6, [], { today: day }), turns)
    turns[first.turn!.group] = { day, at: first.turn!.at }
    assert.equal(coachSays(diary, day, dad(6, [], { today: day }), turns).line, first.line)
    seen.push(first.line)
  }
  assert.deepEqual(seen.slice(0, 4), builtInLines.nudge)
  assert.equal(seen[4], seen[0])
  // Each group keeps its own place, and Claude's lines take no turn.
  assert.equal(coachSays(diary, '2027-03-25', dad(0, [], { today: '2027-03-25' }), turns).line, firstOf('trained'))
  assert.equal(coachSays({ ...diary, coachLines: { [today]: 'Hi.' } }, today, dad(0)).turn, undefined)
})

test('the turns are remembered on this device, and a broken or missing store is only a fresh start', () => {
  const kept = new Map<string, string>()
  const storage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) }
  keepTurn(today, { group: 'nudge', at: 2 }, storage)
  keepTurn(today, { group: 'unwell', at: 1 }, storage)
  assert.deepEqual(readTurns(storage), { nudge: { day: today, at: 2 }, unwell: { day: today, at: 1 } })
  kept.set([...kept.keys()][0], 'not json')
  assert.deepEqual(readTurns(storage), {})
  const broken = { getItem: () => { throw new Error('blocked') }, setItem: () => { throw new Error('full') } }
  assert.deepEqual(readTurns(broken), {})
  assert.doesNotThrow(() => keepTurn(today, { group: 'first', at: 0 }, broken))
})

test('the grid shows two weeks ending on Dad Band’s today, and goes back while there is more', () => {
  const data = dad(1, [workout('2027-03-14', ['legs'])], { earlier: [workout('2027-01-20', ['back'])] })
  const now = grid(data, 0)
  assert.equal(now.days.length, 14)
  assert.deepEqual([now.days[0], now.days[13]], ['2027-03-02', '2027-03-15'])
  assert.ok(now.older)
  const back = grid(data, 1)
  assert.deepEqual([back.days[0], back.days[13]], ['2027-02-16', '2027-03-01'])
  assert.ok(back.older)
  assert.ok(grid(data, 3).days.includes('2027-01-20'))
  assert.ok(!grid(data, 3).older)
})

test('the most trained body part comes first, with days trained in view and days since', () => {
  const data = dad(1, [
    workout('2027-03-14', ['back', 'arms']), workout('2027-03-14', ['back']), workout('2027-03-10', ['back', 'legs']),
    workout('2027-03-06', ['arms']), workout('2027-03-15', ['legs'], 'bike'), workout('2027-03-13', [], 'walk'),
  ], { earlier: [workout('2027-01-20', ['core', 'legs'])] })
  const { rows, outings } = grid(data, 0)
  // Level on days and on how lately: Dad Band's own order.
  assert.deepEqual(rows.map((r) => r.area), ['arms', 'back', 'legs', 'core', 'chest', 'shoulders'])
  assert.deepEqual(rows.map((r) => r.count), [2, 2, 1, 0, 0, 0]) // two sessions on a day are one day
  assert.deepEqual(rows.map((r) => r.since), [1, 1, 5, 54, null, null])
  assert.deepEqual([...rows[1].days].sort(), ['2027-03-10', '2027-03-14'])
  // Walks and rides keep to their own row, and a ride isn't counted as leg day.
  assert.deepEqual([...outings.days].sort(), ['2027-03-13', '2027-03-15'])
  assert.deepEqual([outings.count, outings.since], [2, 0])
})

test('the calorie total adds both ends for the two weeks in view, and says how many workouts it covers', () => {
  const range = (date: string, low: number, high: number, type?: Workout['type']): Workout =>
    ({ ...workout(date, [], type), estimated_calories: [low, high] })
  const data = dad(1, [
    range('2027-03-15', 60, 90), range('2027-03-15', 50, 80, 'walk'), workout('2027-03-10'), range('2027-03-02', 0, 10),
  ], { earlier: [range('2027-03-01', 700, 900), range('2027-02-16', 600, 800), workout('2027-02-01')] })
  assert.deepEqual(grid(data, 0).moving, { range: [110, 180], known: 3, of: 4 })
  // It follows the page, and a workout on the edge counts once.
  assert.deepEqual(grid(data, 1).moving, { range: [1300, 1700], known: 2, of: 2 })
  // No estimate at all is nothing to show, not zero. So is an empty stretch, or an older function that sends none.
  assert.equal(grid(data, 2).moving, null)
  assert.equal(grid(data, 3).moving, null)
  assert.equal(grid({ days: 1, today, workouts: [workout('2027-03-14')] }, 0).moving, null)
  assert.equal(aboutKcal([60, 90]), 'about 60 to 90 kcal')
  assert.equal(aboutKcal([1300, 1700]), 'about 1,300 to 1,700 kcal')
})

test('with only 30 days from an older Dad Band link, nothing further back is claimed', () => {
  const data = { days: 40, today, workouts: [workout('2027-03-01', ['legs']), workout('2027-02-14', ['back'])] }
  assert.ok(grid(data, 0).older)
  assert.ok(!grid(data, 1).older)
  const { rows } = grid(data, 0)
  assert.equal(rows.find((r) => r.area === 'core')!.since, undefined) // not known, which isn't “not yet”
  assert.equal(rows.find((r) => r.area === 'back')!.since, 29)
  assert.equal(grid({ days: null, today, workouts: [] }, 0).rows[0].since, null)
})

test('the week’s most trained body parts, and how many days they had', () => {
  assert.deepEqual(mostWorked([]), null)
  assert.deepEqual(mostWorked([workout('2027-03-14', [], 'walk'), workout('2027-03-14', ['legs'], 'bike')]), null)
  assert.deepEqual(
    mostWorked([workout('2027-03-14', ['back', 'legs']), workout('2027-03-12', ['legs']), workout('2027-03-11', ['core'])]),
    { areas: ['legs'], days: 2 },
  )
  assert.deepEqual(mostWorked([workout('2027-03-14', ['back', 'legs', 'core'])]), { areas: ['legs', 'back', 'core'], days: 1 })
})

test('Bao is still lifting for three hours after a workout ends, until his pyjamas', () => {
  const at = (time: string) => new Date(`${today}T${time}:00+08:00`)
  const lifted = (more: object) => dad(0, [{ ...workout(today), ...more }])
  const shows = (training: TrainingState, times: [string, boolean][]) => {
    for (const [time, lifting] of times) assert.equal(baoIsLifting(training, at(time)), lifting, time)
  }
  // 14:30 for 15 minutes, so the three hours run out at 17:45.
  shows(lifted({ time: '14:30' }), [['14:29', false], ['14:30', true], ['17:44', true], ['17:45', false]])
  shows(lifted({ time: '20:00' }), [['21:59', true], ['22:00', false]])
  // An unknown length counts as none.
  shows(lifted({ time: '06:00', minutes_actual: null }), [['08:59', true], ['09:00', false]])
  // Without a time there is no telling how long ago it was.
  for (const time of [undefined, null, 'later']) shows(lifted({ time }), [['14:30', false]])
  shows('offline', [['14:30', false]])
})
