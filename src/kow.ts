// What Har Kow, CPA says. Cheeky, never scolding, and nothing the books can't back up.
import type { Diary, Preferences } from './diary'
import { biggest, categories, dollars, lastWeek, monday, monthOf, monthStart, ranked, share, tally, type MonthPicture } from './money'
import type { CardMonth } from './rewards'

const MONTH_ONLY: Intl.DateTimeFormatOptions = { month: 'long' }
export const monthName = (month: string, options = MONTH_ONLY) =>
  new Date(month + '-01T12:00:00Z').toLocaleDateString('en-GB', { ...options, timeZone: 'UTC' })

const SHUT = 'I can’t open the books just now.'

/** Quiet and birthdays come before any sums. */
function hush({ quiet, birthday }: Preferences, today: string): string | undefined {
  if (quiet) return 'I’m here if you need me.'
  if (birthday === today.slice(5)) return 'Happy birthday! No sums from me today.'
}

export function kowLine(diary: Diary, today: string): string {
  const hushed = hush(diary.preferences, today)
  if (hushed) return hushed
  const left = diary.kowLines?.[today]
  if (left) return left
  if (!diary.money) return SHUT
  const week = lastWeek(diary, today)
  const [first] = biggest(week).top
  if (first) {
    // A meal with no price, or bills that couldn't be read, make the total a minimum.
    const least = week.unpriced || !diary.feelings ? 'at least ' : ''
    const led = first.name.length > 40 ? categories[first.category] : first.name
    const opening = monday(today) === today ? 'Monday again. ' : ''
    return `${opening}Last week ${least}${dollars(week.total)} walked out. ${led} led the way.`
  }
  const { total } = tally(diary, monthStart(monthOf(today)), today)
  if (total) return `${dollars(total)} noted so far this month. I counted twice.`
  return 'Nothing in the books lately. Tell Claude, or add one by hand.'
}

export function monthLine(picture: MonthPicture, { preferences, money }: Diary, today: string): string {
  const hushed = hush(preferences, today)
  if (hushed) return hushed
  if (!money) return SHUT
  const [top] = ranked(picture)
  if (!top) return `Nothing in the books for ${monthName(picture.month)}. Not even a receipt.`
  const [category, cents] = top
  const part = share(cents, picture.total)
  const what = category === 'food' ? 'food' : categories[category]
  if (!picture.finished) return `So far, ${part} on ${what}. The month isn’t over.`
  if (category === 'medical') return `${part} went on medical bills. Look after yourself first.`
  return category === 'food' ? `Wah, ${part} on food. Can eat cheaper or not?` : `Wah, ${part} on ${what}. That’s the big one.`
}

/** A short word on the cards. It never asks anyone to spend more. */
export function kowTip(cards: CardMonth[], preferences: Preferences, today: string): string | undefined {
  if (hush(preferences, today)) return
  const mine = cards.filter(({ card }) => !card.removed)
  for (const { card, caps } of mine) {
    const full = caps.find((cap) => cap.used >= cap.most)
    if (full) return `${card.name}’s ${full.name} bonus is full for the month. Try “Which card next?”.`
  }
  const met = mine.find(({ min }) => min?.met)
  if (met) return `${met.card.name} has passed its minimum, so its bonus is on.`
}
