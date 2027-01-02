// Two weeks of Dad Band at a glance: a row for each body part, a dot for each day it was trained.
import { useState } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react'
import { dateLabel } from './summary'
import { aboutKcal, grid, setsText, workoutTypes, type Move, type TrainingState } from './training'

type Workout = Exclude<TrainingState, string>['workouts'][number]

const capital = (word: string) => word[0].toUpperCase() + word.slice(1)
const short = (day: string) => dateLabel(day, { day: 'numeric', month: 'short' })
const counted = (n: number, thing: string) => `${n} ${thing}${n === 1 ? '' : 's'}`

/** The first couple of lifts, so a closed line already says what was done. */
function highlights(moves: Move[]) {
  const main = moves.filter((m) => setsText(m))
  const more = main.length > 2 ? ` +${main.length - 2} more` : ''
  return main.slice(0, 2).map((m) => m.name).join(', ') + more
}

export function Moves({ moves }: Readonly<{ moves: Move[] }>) {
  const rest = moves.filter((m) => !setsText(m)).map((m) => m.name)
  return (
    <dl>
      {moves.filter((m) => setsText(m)).map((m) => (
        <div key={m.name}>
          <dt>{m.name}</dt>
          <dd>{setsText(m)}</dd>
        </div>
      ))}
      {rest.length > 0 && (
        <div>
          <dt>Also</dt>
          <dd>{rest.join(', ')}</dd>
        </div>
      )}
    </dl>
  )
}

export function WorkoutLine({ workout }: Readonly<{ workout: Workout }>) {
  const { date, type, minutes_actual, estimated_calories, knee, areas, moves } = workout
  const done = highlights(moves)
  const line = (
    <>
      <time dateTime={date}>{short(date)}</time>
      <strong>{workoutTypes[type]}</strong>
      <span>{minutes_actual === null ? '?' : Math.max(1, Math.round(minutes_actual))} min</span>
      <span>Knee {knee ?? 'unknown'}</span>
      {estimated_calories && <em>{aboutKcal(estimated_calories)}</em>}
      {areas.length > 0 && <em>{areas.map(capital).join(' · ')}</em>}
      {done && <em className="hub-moves">{done}</em>}
    </>
  )
  if (!moves.length) return <div className="hub-workout">{line}</div>
  return (
    <details open>
      <summary className="hub-workout">
        {line}
        <ChevronDown size={16} aria-hidden="true" />
      </summary>
      <Moves moves={moves} />
    </details>
  )
}

function DayDetail({ day, workouts }: Readonly<{ day: string; workouts: Workout[] }>) {
  // Workouts come without an ID, so two of a kind on one day are told apart by counting them.
  const seen: Record<string, number> = {}
  const rows = workouts.map((workout) => {
    seen[workout.type] = (seen[workout.type] ?? 0) + 1
    return { workout, id: `${day} ${workout.type} ${seen[workout.type]}` }
  })
  if (!rows.length) return <p className="hub-note">No workout on {short(day)}.</p>
  return (
    <ul>
      {rows.map(({ id, workout }) => (
        <li key={id}>
          <WorkoutLine workout={workout} />
        </li>
      ))}
    </ul>
  )
}

/** How long ago, in words. null has never been, and undefined isn't known. */
function since(days: number | null | undefined) {
  if (days === undefined) return '?'
  if (days === null) return 'not yet'
  if (days === 0) return 'last today'
  return `last ${counted(days, 'day')} ago`
}

const HEAD = 42
const NAME = 22
const DOTS = 18

export function TrainingGrid({ training }: Readonly<{ training: TrainingState }>) {
  // Kept here while Dad Band is being asked again, so coming back to the app doesn't lose the place.
  const [page, setPage] = useState(0)
  const [day, setDay] = useState('')
  if (typeof training === 'string') return null
  const { days, rows, outings, moving, older } = grid(training, page)
  const lines = [
    ...rows.map((r) => ({ ...r, name: capital(r.area) })),
    { ...outings, name: 'Walk & bike' },
  ]
  const all = training.earlier ? [...training.workouts, ...training.earlier] : training.workouts
  const on = (date: string) => all.filter((w) => w.date === date)
  const turn = (step: number) => {
    setPage(page + step)
    setDay('')
  }
  const period = `${short(days[0])} – ${short(days.at(-1)!)}`
  const column = (date: string) => (date === training.today ? ' today' : '')
  return (
    <section className="hub-workouts training" aria-labelledby="workouts-title">
      <div className="hub-week-heading">
        <div>
          <h2 id="workouts-title">Dad Band</h2>
          <p aria-live="polite">{page ? period : 'Last 2 weeks'}</p>
        </div>
        <span className="hub-pager">
          <button type="button" aria-label="Earlier 2 weeks" disabled={!older} onClick={() => turn(1)}>
            <ChevronLeft size={20} />
          </button>
          <button type="button" aria-label="Later 2 weeks" disabled={!page} onClick={() => turn(-1)}>
            <ChevronRight size={20} />
          </button>
        </span>
      </div>
      <div className="hub-grid" style={{ gridTemplateRows: `${HEAD}px repeat(${lines.length}, ${NAME}px ${DOTS}px)` }}>
        {days.map((date, i) => {
          const count = on(date).length
          const done = count ? counted(count, 'workout') : 'no workout'
          return (
            <button
              key={date}
              type="button"
              className={'hub-grid-day' + column(date)}
              style={{ gridColumn: i + 1 }}
              aria-pressed={day === date}
              aria-label={`${dateLabel(date)}: ${done}`}
              onClick={() => setDay(day === date ? '' : date)}
            >
              {dateLabel(date, { weekday: 'narrow' })}
              <b>{Number(date.slice(8))}</b>
            </button>
          )
        })}
        {lines.map((line, row) => (
          <div key={line.name} className="hub-grid-line">
            <p className="hub-grid-name" style={{ gridRow: 2 + row * 2 }}>
              <span>
                <strong>{line.name}</strong>
                {line.count > 0 && ` ${counted(line.count, 'day')} `}
              </span>
              <span>{since(line.since)}</span>
            </p>
            {days.map((date, i) =>
              line.days.has(date) ? (
                <i key={date} aria-hidden="true" style={{ gridRow: 3 + row * 2, gridColumn: i + 1 }} />
              ) : null,
            )}
          </div>
        ))}
      </div>
      {moving && (
        <p className="hub-note">
          Moving, {page ? period : 'last 14 days'}: {aboutKcal(moving.range)}
          {moving.known < moving.of && `, from ${moving.known} of ${moving.of} workouts`}
        </p>
      )}
      {day ? (
        <div aria-live="polite">
          <DayDetail key={day} day={day} workouts={on(day)} />
        </div>
      ) : (
        <p className="hub-note">Tap a day to see the workout.</p>
      )}
      {lines.some((line) => line.since === undefined) && <p className="hub-note">? means not known: older workouts didn’t load.</p>}
    </section>
  )
}
