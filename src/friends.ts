// What the friends look like and say, shared so Home and their own pages can't disagree.
// The one exception is on Bao's page: just after a workout he is shown lifting there, and not on Home.
import { baoPicture } from './bao'
import type { Diary } from './diary'
import { ongoing } from './feelings'
import { baoMessage } from './Views'

/** Bao as the food page shows him on `day`. He is poorly along with the person, except on a birthday. */
export function baoNow(diary: Diary, day: string, today: string, now: Date) {
  const going = ongoing(diary.feelings, today)
  const items = diary.entries.filter((e) => e.date === day)
  return {
    picture: baoPicture(now, going.length > 0 && diary.preferences.birthday !== today.slice(5)),
    line: baoMessage(items, diary.preferences, day, diary.lines?.[day], day === today ? going : []),
  }
}
