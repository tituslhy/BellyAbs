import { useState } from 'react'
import { Bike, ChevronDown, ChevronRight, Dumbbell, Footprints, Search } from 'lucide-react'
import { icons } from './category-icons'
import type { Entry, Feeling } from './diary'
import { DayList } from './FeelingList'
import { journalDays, journalFilters, type JournalFilter, type Workout } from './journal'
import { categories, origin, paidLabel, type Card, type Expense } from './money'
import { dateLabel, money } from './summary'
import { Moves } from './TrainingGrid'
import { aboutKcal, trainingStatus, workoutTypes, type TrainingState } from './training'

const outingIcons: Partial<Record<Workout['type'], typeof Bike>> = { walk: Footprints, bike: Bike }

function WorkoutRow({ workout }: Readonly<{ workout: Workout }>) {
  const { type, minutes_actual, estimated_calories, knee, areas, moves } = workout
  const Icon = outingIcons[type] ?? Dumbbell
  const row = (
    <>
      <span className="feeling-art" aria-hidden="true"><Icon size={26} /></span>
      <span className="meal-text">
        <strong>{workoutTypes[type]}</strong>
        <span>
          {minutes_actual === null ? '?' : Math.max(1, Math.round(minutes_actual))} min
          {estimated_calories && ' · ' + aboutKcal(estimated_calories)} · knee {knee ?? 'unknown'}
        </span>
      </span>
    </>
  )
  if (!moves.length) return <div className="journal-workout">{row}</div>
  return (
    <details>
      <summary className="journal-workout">
        {row}
        <ChevronDown size={17} aria-hidden="true" />
      </summary>
      <div className="journal-moves">
        {areas.length > 0 && <p>{areas.map((a) => a[0].toUpperCase() + a.slice(1)).join(' · ')}</p>}
        <Moves moves={moves} />
      </div>
    </details>
  )
}

function ExpenseRow({ expense, cards, open }: Readonly<{ expense: Expense; cards: Card[]; open: () => void }>) {
  const { id, name, category, cents, method } = expense
  const Icon = icons[category]
  return (
    <button onClick={open}>
      <span className="feeling-art" aria-hidden="true"><Icon size={26} /></span>
      <span className="meal-text">
        <strong>{name}</strong>
        <span>
          {categories[category]}
          {method && ' · ' + paidLabel(method, cards)}
          {origin({ source: 'expense', id }) === 'bill' && ' · Regular bill'}
        </span>
      </span>
      <b>{money(cents)}</b>
      <ChevronRight size={17} />
    </button>
  )
}

const nothingYet: Record<JournalFilter, string> = {
  all: 'Your meals will appear here as you log them.',
  food: 'Your meals will appear here as you log them.',
  body: 'Nothing about how you’ve felt yet.',
  training: 'No workouts to show.',
  money: 'Nothing spent outside meals and medical bills yet.',
}

export function Journal({ entries, feelings, expenses, cards = [], training, today, editMeal, editFeeling, editExpense, start = 'all' }: Readonly<{
  entries: Entry[]
  feelings?: Feeling[]
  expenses?: Expense[]
  cards?: Card[]
  training: TrainingState
  today: string
  editMeal: (entry: Entry) => void
  editFeeling: (feeling: Feeling) => void
  editExpense: (expense: Expense) => void
  start?: JournalFilter
}>) {
  const [filter, setFilter] = useState<JournalFilter>(start)
  const [search, setSearch] = useState('')
  // Dad Band's last 30 days, and everything before them when the newer function sent it.
  const workouts = typeof training === 'string' ? undefined : [...training.workouts, ...(training.earlier ?? [])]
  const books = { entries, feelings, expenses, workouts }
  const days = journalDays(books, filter, search)
  const empty = !journalDays(books, filter, '').length
  const shows = (kind: JournalFilter) => filter === 'all' || filter === kind
  // A part that couldn't be read is not the same as a part with nothing in it.
  const unread = (filter === 'body' && !feelings) || (filter === 'money' && !expenses) || (filter === 'training' && !workouts)
  const bao = <img src="/bao-company.webp" alt="" />
  return (
    <section className="panel journal">
      <div className="section-heading">
        <h1>Journal</h1>
        {!empty && bao}
      </div>
      <fieldset className="journal-filters" aria-label="Show">
        {(Object.keys(journalFilters) as JournalFilter[]).map((kind) => (
          <button key={kind} aria-pressed={filter === kind} onClick={() => setFilter(kind)}>{journalFilters[kind]}</button>
        ))}
      </fieldset>
      {shows('body') && !feelings && <p>Your feelings couldn’t be loaded.</p>}
      {shows('money') && !expenses && <p>Your spending couldn’t be loaded.</p>}
      {shows('training') && typeof training === 'string' && <p>{trainingStatus[training]}</p>}
      {shows('training') && typeof training !== 'string' && !training.earlier && (
        <p className="journal-note">Only the last 30 days of workouts loaded.</p>
      )}
      <label className="search">
        <Search size={19} />
        <input
          type="search"
          placeholder="Search your journal"
          aria-label="Search diary"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </label>
      {empty ? (
        !unread && (
          <div className="journal-empty">
            {bao}
            <p>{nothingYet[filter]}</p>
          </div>
        )
      ) : (
        !days.length && <p>No matches. Try another name.</p>
      )}
      {days.map((day) => (
        <section className="group" key={day.date}>
          <h3>{dateLabel(day.date, { day: 'numeric', month: 'short', year: 'numeric', weekday: 'short' })}</h3>
          <DayList
            meals={day.meals}
            feelings={day.feelings}
            day={day.date}
            today={today}
            editMeal={editMeal}
            editFeeling={editFeeling}
          >
            {/* Workouts come without an ID. Their place in the day tells two of a kind apart. */}
            {day.workouts.map((workout, i) => <WorkoutRow key={'workout ' + i} workout={workout} />)}
            {day.expenses.map((expense) => (
              <ExpenseRow key={'expense ' + expense.id} expense={expense} cards={cards} open={() => editExpense(expense)} />
            ))}
          </DayList>
        </section>
      ))}
    </section>
  )
}
