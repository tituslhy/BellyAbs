import { useState, type ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import { OfflineError } from './cloud'
import type { Entry, Feeling } from './diary'
import { dayNumber, isGoing, needsLastDay, timeline, typeNames } from './feelings'
import { dateLabel, displayTime, MealRow, money } from './summary'

/** Each type has its own shape as well as its own colour. */
export const TypeMark = ({ type, className = '' }: { type: Feeling['type']; className?: string }) => (
  <i aria-hidden="true" className={`mark ${type} ${className}`} />
)

/** What to say about one feeling on one day, such as “3:00 pm · meh · until Wed 12 Jul”. */
export function feelingDetails(feeling: Feeling, day: string, today: string): string {
  const { date, time, level, type, last_day } = feeling
  const ended = !isGoing(feeling, today)
  return [
    date === day ? time && displayTime(time) : `day ${dayNumber(feeling, day)}`,
    type === 'checkup' ? typeNames.checkup : level,
    date === day && type !== 'checkup' && (ended ? last_day > date && `until ${dateLabel(last_day)}` : 'still going'),
  ].filter(Boolean).join(' · ')
}

function FeelingRow({ feeling, day, today, edit }: {
  feeling: Feeling
  day: string
  today: string
  edit: (feeling: Feeling) => void
}) {
  return (
    <button onClick={() => edit(feeling)}>
      <span className="feeling-art"><TypeMark type={feeling.type} /></span>
      <span className="meal-text">
        <strong>{feeling.name}</strong>
        <span>{feelingDetails(feeling, day, today)}</span>
      </span>
      {feeling.cents != null && <b aria-description="Medical bill">{money(feeling.cents)}</b>}
      <ChevronRight size={17} />
    </button>
  )
}

/** A day's meals and feelings together, newest first. Whatever has no time of day follows them. */
export function DayList({ meals, feelings, day, today, editMeal, editFeeling, children }: {
  meals: Entry[]
  feelings: Feeling[]
  day: string
  today: string
  editMeal: (meal: Entry) => void
  editFeeling: (feeling: Feeling) => void
  children?: ReactNode
}) {
  return (
    <div className="meals">
      {timeline(meals, feelings, day).map(({ meal, feeling }) =>
        meal ? <MealRow key={meal.id} entry={meal} edit={editMeal} />
        : feeling && <FeelingRow key={'feeling ' + feeling.id} feeling={feeling} day={day} today={today} edit={editFeeling} />,
      )}
      {children}
    </div>
  )
}

/** Something that is still bothering the person, with the two answers it may need. */
function OngoingRow({ feeling, today, viewOnly, save, edit }: {
  feeling: Feeling
  today: string
  viewOnly: boolean
  save: (feeling: Feeling) => Promise<void>
  edit: (feeling: Feeling) => void
}) {
  const [asking, setAsking] = useState(false)
  const [lastDay, setLastDay] = useState(feeling.last_day)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const answered = feeling.last_day === today
  async function send(changes: Partial<Feeling>) {
    setBusy(true)
    setError('')
    try {
      await save({ ...feeling, ...changes })
      setAsking(false)
    } catch (reason) {
      setError(reason instanceof OfflineError
        ? 'Can’t reach your online diary. It’s safe to try again.'
        : 'Couldn’t save that. Please try again.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="ongoing" role="group" aria-label={feeling.name}>
      <button className="ongoing-name" onClick={() => edit(feeling)}>
        <TypeMark type={feeling.type} />
        <span>
          <strong>{feeling.name}</strong>, day {dayNumber(feeling, today)}
          {feeling.level && ` · ${feeling.level}`}
        </span>
      </button>
      {asking ? (
        <form
          onSubmit={(event) => {
            event.preventDefault()
            void send({ over: true, last_day: lastDay })
          }}
        >
          <label>
            Glad it’s gone. When did it last bother you?
            <input
              type="date"
              required
              min={feeling.date}
              max={today}
              value={lastDay}
              onChange={(event) => setLastDay(event.target.value)}
            />
          </label>
          <button type="button" disabled={busy} onClick={() => setAsking(false)}>Cancel</button>
          <button type="submit" className="better" disabled={busy || viewOnly}>Done</button>
        </form>
      ) : (
        <div className="ongoing-actions">
          <button aria-pressed={answered} disabled={busy || viewOnly} onClick={() => answered || send({ last_day: today })}>
            {answered && '✓ '}Still there
          </button>
          <button
            className="better"
            disabled={busy || viewOnly}
            onClick={() => {
              setLastDay(feeling.last_day)
              if (needsLastDay(feeling, today)) setAsking(true)
              else void send({ over: true })
            }}
          >
            Better
          </button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  )
}

export function Ongoing({ feelings, ...props }: { feelings: Feeling[] } & Omit<Parameters<typeof OngoingRow>[0], 'feeling'>) {
  return feelings.map((feeling) => <OngoingRow key={feeling.id} feeling={feeling} {...props} />)
}
