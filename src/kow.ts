// What Har Kow, CPA says. Cheeky, never scolding, and nothing the books can't back up.
import { dressedAt } from './bao'
import type { Diary, Preferences } from './diary'
import {
  biggest, billsIn, categories, dollars, isBill, lastWeek, monday, monthOf, monthStart, ranked, share, tally,
  withoutBills, type MonthPicture,
} from './money'
import type { CardMonth } from './rewards'

// He changes at the same hours as Bao.
const outfits = [
  [5, 'har-kow-morning'],
  [11, 'har-kow-lunch'],
  [14, 'har-kow'],
  [18, 'har-kow-evening'],
  [22, 'har-kow-night'],
] as const
/** The picture of Har Kow for the time of day in Singapore. */
export const kowPicture = (now: Date) => `/${dressedAt(outfits, now)}.webp`

const MONTH_ONLY: Intl.DateTimeFormatOptions = { month: 'long' }
export const monthName = (month: string, options = MONTH_ONLY) =>
  new Date(month + '-01T12:00:00Z').toLocaleDateString('en-GB', { ...options, timeZone: 'UTC' })

const SHUT = 'I can’t open the books just now.'

/** Quiet and birthdays come before any sums. */
function hush({ quiet, birthday }: Preferences, today: string): string | undefined {
  if (quiet) return 'I’m here if you need me.'
  if (birthday === today.slice(5)) return 'Happy birthday! No sums from me today.'
}

/** Regular bills are left out of what he adds up unless `bills` says otherwise. */
export function kowLine(diary: Diary, today: string, bills = false): string {
  const hushed = hush(diary.preferences, today)
  if (hushed) return hushed
  const left = diary.kowLines?.[today]
  if (left) return left
  if (!diary.money) return SHUT
  const counted = bills ? diary : withoutBills(diary)
  const week = lastWeek(counted, today)
  const [first] = biggest(week).top
  if (first) {
    // A meal with no price, or bills that couldn't be read, make the total a minimum.
    const least = week.unpriced || !diary.feelings ? 'at least ' : ''
    const led = first.name.length > 40 ? categories[first.category] : first.name
    const opening = monday(today) === today ? 'Monday again. ' : ''
    return `${opening}Last week ${least}${dollars(week.total)} walked out. ${led} led the way.`
  }
  const start = monthStart(monthOf(today))
  const { total } = tally(counted, start, today)
  if (total) return `${dollars(total)} noted so far this month. I counted twice.`
  if (billsIn(diary, start, today)) return 'Only regular bills so far this month. I’ve set them aside.'
  return 'Nothing in the books lately. Tell Claude, or add one by hand.'
}

export function monthLine(picture: MonthPicture, { preferences, money }: Diary, today: string): string {
  const hushed = hush(preferences, today)
  if (hushed) return hushed
  if (!money) return SHUT
  const [top] = ranked(picture)
  if (!top) {
    const name = monthName(picture.month)
    // The picture may have had the bills taken out. The books here still have them.
    return money.expenses.some((e) => isBill(e) && monthOf(e.date) === picture.month)
      ? `Only regular bills in ${name}. I’ve set them aside.`
      : `Nothing in the books for ${name}. Not even a receipt.`
  }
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
