import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { blankEntry, type Diary, type Feeling } from '../src/diary'
import { Clinic } from '../src/ClinicView'
import { baoNow } from '../src/friends'
import { kowLine } from '../src/kow'
import { coachPicture, coachSays, type TrainingState } from '../src/training'
import { Home, WeekTotals } from '../src/HomeView'
import { TrainingGrid, WorkoutLine } from '../src/TrainingGrid'

const today = '2027-01-01'
const now = new Date('2027-01-01T04:00:00Z') // noon in Singapore
const headache: Feeling = {
  id: 'head', name: 'Headache', type: 'head', level: 'meh', date: '2026-12-30', time: null, last_day: '2026-12-30',
  over: true, medicine: '', doctor: null, mc_days: null, cents: 8000, note: '',
}
const diary: Diary = {
  entries: [{ ...blankEntry(today), name: 'Toast', time: '09:00', kcal: 400, cents: 280, caffeine: 100 }],
  favourites: [], preferences: { name: '', birthday: '', quiet: false }, feelings: [headache],
  money: { expenses: [], bills: [], cards: [] },
}
const cough: Feeling = { ...headache, id: 'cough', name: 'Cough', type: 'cold', date: today, last_day: today, over: false }
const nothing = () => {}
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
const home = (changes: Partial<Diary> = {}, training: TrainingState = 'loading') => renderToStaticMarkup(createElement(Home, {
  // The 1st is New Year, with its own picture, so Home's friends are looked at on another day.
  diary: { ...diary, ...changes }, today, now: new Date('2027-01-05T04:00:00Z'), training, notices: null, nav: null, goHome: nothing,
  openFood: nothing, openBody: nothing, openMoney: nothing, openWeek: nothing,
}))

test('Home shows today, the days clear and this month’s money', () => {
  const page = text(home())
  assert.match(page, /400 kcal today Caffeine 100 mg, last at 9:00 am/)
  assert.match(page, /2 days clear Last headache on Wednesday/)
  assert.match(page, /S\$2\.80 this month Food S\$2\.80/)
  assert.match(page, /One headache, on Wednesday\./)
  assert.match(page, /S\$3 total/)
  assert.doesNotMatch(page, /\$80|Couldn’t/) // December's bill isn't in January
})

test('a partly known average is marked, and a few cents are not shown as free', () => {
  const yesterday = { ...blankEntry('2026-12-31'), name: 'Kopi', kcal: 100, cents: 40 }
  const page = text(home({ entries: [yesterday, { ...blankEntry('2026-12-31'), name: 'Mystery' }] }))
  assert.match(page, /100 kcal a day\*/)
  assert.match(page, /S&lt;\$1\* total/)
})

test('a bout with no news is never shown as clear days or as a week without sick days', () => {
  const page = (last_day: string) => home({ feelings: [{ ...cough, date: last_day, last_day }] })
  assert.match(text(page('2026-12-10')), /No news on the cough since 10 Dec/)
  // Long quiet, or still going on with no day in this week: neither is a well week.
  for (const day of ['2026-12-10', '2026-12-22']) {
    assert.match(text(page(day)), /No news on the cough this week\..*Body No news/)
    assert.doesNotMatch(page(day), /days clear|No aches|0 aches/)
  }
})

test('feelings that could not be loaded never look like being well', () => {
  const page = text(home({ feelings: undefined }))
  assert.match(page, /Your feelings couldn’t be loaded/)
  assert.match(page, /Couldn’t load your feelings/)
  assert.doesNotMatch(page, /days clear|Nothing to report|No aches|0 aches/)
  // Today's column is marked in every row, with or without feelings.
  for (const markup of [home(), home({ feelings: undefined })]) assert.equal(markup.match(/ today"/g)?.length, 5)
  assert.match(renderToStaticMarkup(createElement(WeekTotals, { diary: { ...diary, feelings: undefined }, today, training: 'loading' })), /<td>\?<\/td>/)
})

test('a meal with unknown amounts is shown as unknown, not as zero', () => {
  const page = text(home({ entries: [{ ...blankEntry(today), name: 'Mystery' }] }))
  assert.match(page, /— kcal today/)
  assert.match(page, /1 entry logged today/)
  assert.match(page, /\? means not known/)
  assert.match(page, /No prices yet/)
  assert.doesNotMatch(page, /\$0/)
})

test('Bao on Home is Bao on the food page, and the doctor is not drawn twice', () => {
  const poorly = { ...diary, feelings: [cough], lines: { [today]: 'Soup is on.' } }
  assert.deepEqual(baoNow(poorly, today, today, now), { picture: '/bao-unwell.webp', line: 'Soup is on.' })
  const page = home(poorly)
  assert.match(page, /Soup is on\./)
  assert.equal(page.split('src="/bao-unwell.webp"').length, 2) // one picture, whatever React preloads
  assert.doesNotMatch(page, /doctor-siu-mai/)
  assert.match(page, /Hear from Bao/)
  assert.match(page, /Hear from Dr. Siew Mai/)
  // A birthday keeps Bao in the party mood.
  const birthday = { ...poorly, preferences: { ...diary.preferences, birthday: '01-01' } }
  assert.equal(baoNow(birthday, today, today, now).picture, '/bao.webp')
  assert.match(home(birthday), /doctor-siu-mai/)
  // A past day on the food page says nothing about today's cough.
  assert.doesNotMatch(baoNow({ ...diary, feelings: [cough] }, '2026-12-31', today, now).line, /cough|Rest up/i)
})

test('from 10 pm to 5 am Singapore time everyone is asleep in one picture, and each can still be heard', () => {
  const at = (time: string) => renderToStaticMarkup(createElement(Home, {
    diary, today, now: new Date(`2027-01-05T${time}:00+08:00`), training: 'loading', notices: null, nav: null,
    goHome: nothing, openFood: nothing, openBody: nothing, openMoney: nothing, openWeek: nothing,
  }))
  for (const time of ['05:00', '21:59']) {
    assert.match(at(time), /hub-cast/)
    assert.doesNotMatch(at(time), /dumplings-asleep/)
  }
  for (const time of ['22:00', '04:59']) {
    const page = at(time)
    assert.match(page, /src="\/dumplings-asleep\.webp"/)
    assert.doesNotMatch(page, /hub-cast|hub-basket/)
    // The tap places run left to right as the friends lie.
    assert.deepEqual([...page.matchAll(/aria-label="Hear from ([^"]+)"/g)].map((m) => m[1]),
      ['Dr. Siew Mai', 'Bao', 'Har Kow, CPA', 'Coach Cheong Fun'])
    assert.match(page, /--tip:47%/) // Bao speaks first, from the middle
  }
})

test('on New Year’s Day and the 2nd one festival picture takes the steamer’s place until bedtime', () => {
  const at = (when: string, changes: Partial<Diary> = {}) => renderToStaticMarkup(createElement(Home, {
    diary: { ...diary, ...changes }, today, now: new Date(`${when}+08:00`), training: 'loading', notices: null, nav: null,
    goHome: nothing, openFood: nothing, openBody: nothing, openMoney: nothing, openWeek: nothing,
  }))
  for (const when of ['2027-01-01T05:00', '2027-01-02T21:59', '2028-01-01T12:00']) {
    const page = at(when)
    assert.match(page, /src="\/new-year\.webp"/)
    assert.doesNotMatch(page, /hub-cast|dumplings-asleep/)
    assert.deepEqual([...page.matchAll(/aria-label="Hear from ([^"]+)"/g)].map((m) => m[1]),
      ['Dr. Siew Mai', 'Bao', 'Coach Cheong Fun', 'Har Kow, CPA'])
    assert.match(page, /--tip:45%/) // Bao speaks first
  }
  // Being unwell doesn't put the festival away, and Bao still says how things are.
  const poorly = at('2027-01-01T12:00', { feelings: [cough] })
  assert.match(poorly, /src="\/new-year\.webp"/)
  assert.doesNotMatch(poorly, /bao-unwell/)
  // They sleep as on any night, and the 3rd is an ordinary day.
  assert.match(at('2027-01-01T04:59'), /dumplings-asleep/)
  assert.match(at('2027-01-02T22:00'), /dumplings-asleep/)
  assert.doesNotMatch(at('2027-01-03T12:00'), /new-year/)
})

test('each festival has its day, and a year with no dates yet keeps only the ones that never move', () => {
  const picture = (day: string) => /class="hub-scene"><img src="\/([a-z-]+)\.webp"/.exec(renderToStaticMarkup(createElement(Home, {
    diary, today, now: new Date(`${day}T12:00+08:00`), training: 'loading', notices: null, nav: null,
    goHome: nothing, openFood: nothing, openBody: nothing, openMoney: nothing, openWeek: nothing,
  })))?.[1]
  const in2027 = {
    'hari-raya-puasa': '03-10', 'good-friday': '03-26', 'labour-day': '05-01', 'hari-raya-haji': '05-17',
    'vesak-day': '05-20', 'national-day': '08-09', 'childrens-day': '10-08', deepavali: '10-28', christmas: '12-25',
  }
  for (const [id, day] of Object.entries(in2027)) assert.equal(picture('2027-' + day), id)
  // Chinese New Year has its eve and both days.
  for (const day of ['02-05', '02-06', '02-07']) assert.equal(picture('2027-' + day), 'chinese-new-year')
  for (const day of ['02-04', '02-08', '03-11']) assert.equal(picture('2027-' + day), undefined)
  // 2029 hasn't been added.
  assert.equal(picture('2029-03-10'), undefined)
  assert.equal(picture('2029-12-25'), 'christmas')
})

test('money that couldn’t be read is never shown as nothing spent', () => {
  const page = text(home({ money: undefined }))
  assert.match(page, /Your money records couldn’t be loaded/)
  assert.doesNotMatch(page, /this month|Nothing recorded this month/)
})

test('a bout that cleared the day it began has her celebrating on Home and at the clinic, beside a line left for her', () => {
  const cleared = { ...diary, feelings: [{ ...cough, over: true }], doctorLines: { [today]: 'Well, that was quick.' } }
  const clinic = renderToStaticMarkup(createElement(Clinic, {
    diary: cleared, today, now, viewOnly: true, save: async () => {}, edit: nothing, children: 'Clinic',
  }))
  for (const page of [home(cleared), clinic]) assert.match(page, /src="\/doctor-siu-mai-celebrating\.webp"/)
  assert.match(clinic, /Well, that was quick\./)
})

test('Coach uses the Dad Band count, and training counts every workout in these seven days only', () => {
  const data: TrainingState = { days: 3, today, workouts: [
    { date: '2026-12-29', type: 'gym', minutes_actual: 8.5, knee: 'angry', areas: [], moves: [] },
    { date: '2026-12-29', type: 'walk', minutes_actual: 9, knee: null, areas: [], moves: [] },
    { date: '2026-12-26', type: 'girls', minutes_actual: null, knee: 'good', areas: [], moves: [] },
    { date: '2026-12-25', type: 'bike', minutes_actual: 12, knee: null, areas: [], moves: [] },
  ] }
  const page = home({}, data)
  assert.match(page, /href="https:\/\/dad-band\.vercel\.app\/"/)
  assert.match(text(page), /Training 3 days ago Last workout, in Dad Band/)
  assert.match(page, /Hear from Coach Cheong Fun/)
  assert.match(text(page), /Training 3 workouts 1 2/) // no body parts named, so the count it is
  const table = renderToStaticMarkup(createElement(WeekTotals, { diary, today, training: data }))
  assert.match(table, /<td>2<\/td>/)
  const well = { ...diary, feelings: [] }
  assert.equal(coachSays(well, today, data).line, 'Rest day also counts. I’m the coach, I decide.')
  assert.equal(coachSays({ ...diary, feelings: [cough] }, today, data).line, 'Rest up. My whistle can wait.')
  for (const changes of [{ feelings: [cough] }, { feelings: undefined },
    { preferences: { ...diary.preferences, quiet: true } }, { preferences: { ...diary.preferences, birthday: '01-01' } }])
    assert.doesNotMatch(coachSays({ ...well, ...changes }, today, data).line, /Rest day/)
})

test('a workout says what was done and opens to every set, with older ones marked as best sets', () => {
  const workout = { date: today, type: 'gym' as const, minutes_actual: 15.1, knee: 'good' as const, areas: ['legs', 'back'], moves: [
    { name: 'Made-up row', sets: [{ reps_per_side: 8, kg: 5 }, { reps_per_side: 7, kg: 5, cut_short: true }] },
    { name: 'Made-up carry', sets: [{ seconds: 20, kg_per_hand: 10 }] },
    { name: 'Made-up press', best_set_only: { reps: 10 } },
    { name: 'Made-up stretch' },
  ] }
  const page = text(renderToStaticMarkup(createElement(WorkoutLine, { workout })))
  assert.match(page, /15 min Knee good Legs · Back Made-up row, Made-up carry \+1 more/)
  assert.match(page, /Made-up row 8 a side × 5 kg, 7 a side × 5 kg \(cut short\)/)
  assert.match(page, /Made-up carry 20 s × 10 kg each hand Made-up press Best set: 10 reps Also Made-up stretch/)
  assert.doesNotMatch(page, /15\.1/)
})

test('the grid names each body part, most trained first, with days trained and days since', () => {
  const gym = (date: string, areas: string[]) => ({ date, type: 'gym' as const, minutes_actual: 15, knee: null, areas, moves: [] })
  const data: TrainingState = { days: 0, today, workouts: [gym(today, ['back']), gym('2026-12-28', ['back', 'legs'])], earlier: [gym('2026-11-30', ['core'])] }
  const page = text(home({}, data))
  assert.match(page, /Dad Band Last 2 weeks/)
  assert.match(page, /Back 2 days last today Legs 1 day last 4 days ago Core last 32 days ago Arms not yet Chest not yet Shoulders not yet Walk &amp; bike not yet/)
  assert.match(page, /Tap a day to see the workout/)
  assert.equal(home({}, data).match(/aria-label="[^"]*\d (Dec|Jan)[^"]*"/g)!.length, 14)
  assert.match(home({}, data), /aria-label="Fri 1 Jan: 1 workout"/)
  assert.match(home({}, data), /aria-label="Thu 31 Dec: no workout"/)
  // No streaks, targets or scores.
  assert.doesNotMatch(page, /streak|target|score|goal/i)
})

test('calories burnt stay with the training, as a range, and say when some workouts have none', () => {
  const gym = (date: string, estimated_calories?: [number, number]) =>
    ({ date, type: 'gym' as const, minutes_actual: 15, knee: null, areas: [], moves: [], estimated_calories })
  const shown = (...workouts: ReturnType<typeof gym>[]): TrainingState => ({ days: 0, today, workouts, earlier: [] })
  const line = (training: TrainingState) => text(renderToStaticMarkup(createElement(TrainingGrid, { training })))
  const some = shown(gym(today, [60, 90]), gym('2026-12-30', [50, 80]), gym('2026-12-28'))
  assert.match(line(some), /Moving, last 14 days: about 110 to 170 kcal, from 2 of 3 workouts/)
  assert.match(line(shown(gym(today, [60, 90]))), /Moving, last 14 days: about 60 to 90 kcal Tap a day/)
  assert.doesNotMatch(line(shown(gym(today))), /Moving|kcal/)
  assert.match(text(renderToStaticMarkup(createElement(WorkoutLine, { workout: gym(today, [60, 90]) }))), /15 min Knee unknown about 60 to 90 kcal/)
  assert.doesNotMatch(text(renderToStaticMarkup(createElement(WorkoutLine, { workout: gym(today) }))), /kcal/)
  // Home says it once, in the grid, and the week’s table with the food in it never does.
  assert.equal(text(home({}, some)).match(/about \d/g)?.length, 1)
  const table = (training: TrainingState) => renderToStaticMarkup(createElement(WeekTotals, { diary, today, training }))
  assert.equal(table(some), table(shown(gym(today), gym('2026-12-30'), gym('2026-12-28'))))
})

test('the week says which body parts were worked most, and how evenly', () => {
  const gym = (date: string, areas: string[]) => ({ date, type: 'gym' as const, minutes_actual: 15, knee: null, areas, moves: [] })
  const week = (...workouts: ReturnType<typeof gym>[]) => text(home({}, { days: 0, today, workouts, earlier: [] }))
  assert.match(week(gym(today, ['back', 'legs']), gym('2026-12-29', ['legs'])), /Training Most: legs/)
  assert.match(week(gym(today, ['back', 'legs'])), /Training Most: legs, back/)
  assert.match(week(gym(today, ['back', 'legs', 'core'])), /Training 3 areas, 1 day each/)
})

test('Coach distinguishes today, no history, an older workout and an unavailable read', () => {
  for (const state of ['offline', 'setup', 'loading', 'error'] as const) {
    const page = home({}, state)
    assert.doesNotMatch(page, /Last workout|0 days ago|No workouts|0 workouts|Sigh/)
    assert.match(page, /Training/)
    assert.match(coachSays({ ...diary, feelings: [] }, today, state).line, /Dad Band|online/)
  }
  assert.match(text(home({}, { days: 0, today, workouts: [] })), /Training Today Last workout/)
  assert.match(text(home({}, { days: 1, today, workouts: [] })), /Training 1 day ago Last workout/)
  assert.match(text(home({}, { days: 65, today, workouts: [] })), /Training 65 days ago Last workout/)
  assert.match(text(home({}, { days: null, today, workouts: [] })), /No workouts in Dad Band yet/)
})

test('the Coach takes turns between three poses, and is only proud on a day with a workout', () => {
  const days = ['2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04']
  const poses = days.map(day => coachPicture(day, 'offline'))
  assert.equal(new Set(poses.slice(0, 3)).size, 3)
  assert.equal(poses[3], poses[0])
  assert.ok(!poses.some(pose => pose.includes('proud')))
  assert.equal(coachPicture(days[0], { days: 0, today: days[0], workouts: [] }), '/cheong-fun-proud.webp')
  assert.equal(coachPicture(days[0], { days: 2, today: days[0], workouts: [] }), poses[0])
})

test('a line Claude left for the day wins for Har Kow and the Coach, but not over quiet or a birthday', () => {
  const left = { ...diary, kowLines: { [today]: 'Kow line.' }, coachLines: { [today]: 'Coach line.' }, feelings: [cough] }
  assert.equal(kowLine(left, today), 'Kow line.')
  assert.equal(coachSays(left, today, 'offline').line, 'Coach line.')
  assert.notEqual(kowLine(left, '2027-01-02'), 'Kow line.')
  assert.notEqual(coachSays(left, '2027-01-02', 'offline').line, 'Coach line.')
  for (const preferences of [{ ...diary.preferences, quiet: true }, { ...diary.preferences, birthday: today.slice(5) }]) {
    assert.notEqual(kowLine({ ...left, preferences }, today), 'Kow line.')
    assert.notEqual(coachSays({ ...left, preferences }, today, 'offline').line, 'Coach line.')
  }
})

test('a Dad Band date that differs from this phone is never counted as a week without workouts', () => {
  const ahead: TrainingState = { days: 0, today: '2027-01-02', workouts: [
    { date: '2027-01-02', type: 'gym', minutes_actual: 9, knee: null, areas: [], moves: [] },
  ] }
  const page = text(home({}, ahead))
  assert.match(page, /Dad Band is on another date/)
  assert.match(page, /Dad Band Last 2 weeks/)
  assert.doesNotMatch(page, /0 workouts/)
  const table = renderToStaticMarkup(createElement(WeekTotals, { diary, today, training: ahead }))
  assert.match(text(table), /so training isn’t counted by day/)
})

test('Home leaves regular bills out of the month until Har Kow is told to count them', () => {
  const rent = { id: 'bill-rent-2027-01', name: 'Rent', category: 'home' as const, date: today, cents: 100_000, note: '' }
  const books = { money: { expenses: [rent], bills: [], cards: [] } }
  assert.match(text(home(books)), /S\$2\.80 this month Food S\$2\.80 · Without regular bills/)
  const full = renderToStaticMarkup(createElement(Home, {
    diary: { ...diary, ...books }, today, now, training: 'loading', withBills: true, notices: null, nav: null,
    goHome: nothing, openFood: nothing, openBody: nothing, openMoney: nothing, openWeek: nothing,
  }))
  assert.match(text(full), /S\$1,002\.80 this month/)
  assert.match(text(home({ ...books, entries: [] })), /Only regular bills so far this month/)
})
