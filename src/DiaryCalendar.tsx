import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, CornerDownLeft, X } from 'lucide-react'
import { localDate, shiftDate, type Entry } from './diary'
import { dateLabel } from './summary'
import './calendar.css'

type CalendarProps = {
  day: string
  today: string
  entries: Entry[]
  birthday: string
  select: (day: string) => void
}

const weekdays = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']
const fullDate = { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' } as const

function monthStart(date: string) {
  return date.slice(0, 8) + '01'
}

// Set the month from its first day, so 31 January never skips February.
function changeMonth(date: string, offset: number) {
  const start = new Date(monthStart(date) + 'T12:00:00')
  start.setMonth(start.getMonth() + offset)
  const last = new Date(start)
  last.setMonth(last.getMonth() + 1, 0)
  start.setDate(Math.min(Number(date.slice(8)), last.getDate()))
  return localDate(start)
}

export function DiaryCalendar({ day, today, entries, birthday, select }: CalendarProps) {
  const [open, setOpen] = useState(false)
  function choose(date: string) {
    setOpen(false)
    select(date)
  }
  return (
    <>
      <div className="date-control">
        <button aria-label="Previous day" onClick={() => select(shiftDate(day, -1))}>
          <ChevronLeft size={17} />
        </button>
        <button
          className="date-trigger"
          aria-label={'Select day, ' + dateLabel(day, fullDate)}
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => setOpen(true)}
        >
          <CalendarDays size={17} />
          {dateLabel(day)}
          <ChevronDown size={14} />
        </button>
        <button aria-label="Next day" onClick={() => select(shiftDate(day, 1))}>
          <ChevronRight size={17} />
        </button>
      </div>
      {open && (
        <MonthPicker
          day={day}
          today={today}
          entries={entries}
          birthday={birthday}
          select={choose}
          dismiss={() => setOpen(false)}
        />
      )}
    </>
  )
}

function MonthPicker({
  day,
  today,
  entries,
  birthday,
  select,
  dismiss,
}: CalendarProps & { dismiss: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [cursor, setCursor] = useState(day)
  const [months, setMonths] = useState(false)
  const focusDay = useRef(true)
  const first = monthStart(cursor)
  const start = shiftDate(first, -((new Date(first + 'T12:00:00').getDay() + 6) % 7))
  const logged = new Set(entries.map((e) => e.date))
  const title = dateLabel(cursor, months ? { year: 'numeric' } : { month: 'long', year: 'numeric' })
  const step = months ? 12 : 1
  const year = Number(cursor.slice(0, 4))
  const period = months ? 'year' : 'month'

  useLayoutEffect(() => {
    const modal = dialog.current!
    modal.showModal()
    return () => modal.close()
  }, [])
  useLayoutEffect(() => {
    if (focusDay.current && !months) {
      dialog.current?.querySelector<HTMLButtonElement>('[data-cursor]')?.focus({ preventScroll: true })
      focusDay.current = false
    }
  }, [cursor, months])

  function move(next: string, focus = false) {
    if (next.length !== 10 || next.startsWith('0000')) return
    focusDay.current = focus
    setCursor(next)
  }

  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    const weekday = (new Date(cursor + 'T12:00:00').getDay() + 6) % 7
    const delta: Record<string, number> = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -7,
      ArrowDown: 7,
      Home: -weekday,
      End: 6 - weekday,
    }
    if (event.key in delta) move(shiftDate(cursor, delta[event.key]), true)
    else if (event.key === 'PageUp' || event.key === 'PageDown') {
      move(changeMonth(cursor, (event.key === 'PageUp' ? -1 : 1) * (event.shiftKey ? 12 : 1)), true)
    } else return
    event.preventDefault()
  }

  return (
    <dialog
      ref={dialog}
      className="diary-calendar"
      aria-label="Choose a diary date"
      onCancel={dismiss}
      onClick={(e) => {
        if (e.target === e.currentTarget) dismiss()
      }}
    >
      <div>
        <div className="calendar-banner">
          <img src="/bao.webp" alt="" />
          <span aria-hidden="true">✦</span>
          <div>
            <strong>Pick a day</strong>
            <small>{dateLabel(day, fullDate)}</small>
          </div>
          <button aria-label="Close calendar" onClick={dismiss}>
            <X size={18} />
          </button>
        </div>
        <div className="month-bar">
          <button
            aria-label={'Previous ' + period}
            disabled={year === 1 && (months || cursor.slice(5, 7) === '01')}
            onClick={() => move(changeMonth(cursor, -step))}
          >
            <ChevronLeft size={20} />
          </button>
          <button onClick={() => setMonths(!months)} aria-expanded={months} aria-live="polite">
            {title} <ChevronDown size={16} />
          </button>
          <button
            aria-label={'Next ' + period}
            disabled={year === 9999 && (months || cursor.slice(5, 7) === '12')}
            onClick={() => move(changeMonth(cursor, step))}
          >
            <ChevronRight size={20} />
          </button>
        </div>
        {months ? (
          <div className="month-choices">
            {Array.from({ length: 12 }, (_, i) => {
              const offset = i + 1 - Number(cursor.slice(5, 7))
              const date = changeMonth(cursor, offset)
              return (
                <button
                  key={i}
                  aria-pressed={offset === 0}
                  onClick={() => {
                    move(date, true)
                    setMonths(false)
                  }}
                >
                  {dateLabel(date, { month: 'short' })}
                </button>
              )
            })}
          </div>
        ) : (
          <div className="day-grid" onKeyDown={navigate}>
            {weekdays.map((d) => (
              <span key={d}>{d}</span>
            ))}
            {Array.from({ length: 42 }, (_, i) => {
              const date = shiftDate(start, i)
              const party = birthday === date.slice(5)
              const hasLog = logged.has(date)
              return (
                <button
                  key={date}
                  tabIndex={date === cursor ? 0 : -1}
                  data-cursor={date === cursor || undefined}
                  data-outside={monthStart(date) !== first || undefined}
                  data-logged={hasLog || undefined}
                  aria-label={
                    dateLabel(date, fullDate) +
                    (party ? ', birthday' : '') +
                    (hasLog ? ', meals logged' : '')
                  }
                  aria-pressed={date === day}
                  aria-current={date === today ? 'date' : undefined}
                  disabled={date.length !== 10 || date.startsWith('0000')}
                  onClick={() => select(date)}
                >
                  {Number(date.slice(8))}
                  {party && <i aria-hidden="true">🎂</i>}
                </button>
              )
            })}
          </div>
        )}
        <div className="calendar-foot">
          <span>Meals logged</span>
          <button onClick={() => select(today)}>
            <CornerDownLeft size={16} />
            Today
          </button>
        </div>
      </div>
    </dialog>
  )
}
