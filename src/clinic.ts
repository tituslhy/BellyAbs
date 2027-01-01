import { feelingTypes, shiftDate, type Diary, type Entry, type Feeling } from './diary'
import { dayNumber, newestFeeling, ongoing } from './feelings'

export const doctorPicture = '/doctor-siu-mai.webp'
export const levels = ['mild', 'meh', 'awful'] as const
export function worstLevel(feelings: Feeling[]) {
  return levels.filter(level => feelings.some(f => f.level === level)).at(-1)
}

export function doctorMessage(diary: Diary, today: string) {
  if (diary.preferences.quiet || !diary.feelings) return
  const line = diary.doctorLines?.[today]
  if (line) return line
  const going = ongoing(diary.feelings, today)
  if (going.some(f => dayNumber(f, today) >= 7))
    return 'A week is long enough. Go see a real doctor. I am a dumpling.'
  if (worstLevel(going) === 'awful') return 'Bed. Water. That’s the whole prescription.'
  if (going.length) return 'I’ve seen worse. I’ve been steamed.'
  const yesterday = shiftDate(today, -1)
  if (diary.feelings.some(f => f.type !== 'checkup' && f.over && (f.last_day === today || f.last_day === yesterday)))
    return 'Discharged. Don’t come back too soon.'
  if (today.slice(5) <= '01-14') return 'Nothing much to see yet. That’s the good kind of boring.'
  return 'Nobody’s complaining. Go away and enjoy it.'
}

export type ClinicDay = { date: string; bouts: Feeling[]; visits: Feeling[] }

/** A visit can fall outside the bout. Show the visit without extending the coloured days. */
export function clinicYear(feelings: Feeling[], today: string) {
  const year = today.slice(0, 4)
  const first = year + '-01-01'
  const days = new Map<string, ClinicDay>()
  for (let date = first; date.startsWith(year); date = shiftDate(date, 1))
    days.set(date, { date, bouts: [], visits: [] })

  const records: Feeling[] = []
  const bills = { cents: 0, count: 0 }
  for (const f of feelings) {
    const visit = f.type === 'checkup' ? f.date : f.doctor
    const inYear = visit && visit >= first && visit <= today
    if (inYear) days.get(visit)!.visits.push(f)
    if (f.cents != null && (visit ? inYear : f.date >= first && f.date <= today)) {
      bills.cents += f.cents
      bills.count++
    }
    const start = f.date < first ? first : f.date
    const end = f.last_day > today ? today : f.last_day
    if (start <= end || inYear) records.push(f)
    for (let date = start; date <= end; date = shiftDate(date, 1))
      days.get(date)!.bouts.push(f)
  }
  const months = Array.from({ length: 12 }, () => [] as ClinicDay[])
  for (const day of days.values()) months[Number(day.date.slice(5, 7)) - 1].push(day)
  records.sort(newestFeeling)
  return { year, months, records, bills }
}

/** Only starts in the displayed year count. A continuing bout isn't a fresh start on 1 January. */
export function weekdayCounts(records: Feeling[], year: string) {
  return feelingTypes.flatMap(type => {
    if (type === 'checkup') return []
    const starts = records.filter(f => f.type === type && f.date.startsWith(year))
    if (starts.length < 10) return []
    const counts = new Map<string, number>()
    for (const f of starts) {
      const day = new Date(f.date + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'long' })
      counts.set(day, (counts.get(day) ?? 0) + 1)
    }
    return [...counts].filter(([, n]) => n * 2 >= starts.length)
      .map(([day, count]) => ({ type, day, count, total: starts.length }))
  })
}

/** Singapore diary times are local HH:MM. Include the start of the window, exclude the onset itself. */
export function cameBefore(f: Feeling, meals: Entry[]) {
  if (!['head', 'tummy', 'skin'].includes(f.type)) return
  const previous = shiftDate(f.date, -1)
  return meals.filter(m =>
    (m.date === previous && (!f.time || m.time >= f.time)) ||
    (m.date === f.date && (!f.time || m.time < f.time)),
  ).sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time))
}
