import { useEffect, useRef, useState, type ComponentProps } from 'react'
import { X } from 'lucide-react'
import { cameBefore, clinicYear, doctorMessage, doctorPicture, levels, weekdayCounts, worstLevel, type ClinicDay } from './clinic'
import { feelingTypes, type Diary, type Entry, type Feeling } from './diary'
import { ongoing, typeNames } from './feelings'
import { Ongoing, TypeMark } from './FeelingList'
import { useShake } from './shake'
import { dateLabel, displayTime, money } from './summary'

type Filter = Feeling['type'] | null
type ClinicProps = Omit<ComponentProps<typeof Ongoing>, 'feelings'> & { diary: Diary }
const entryCount = (n: number) => n + (n === 1 ? ' entry' : ' entries')

function dayInfo(day: ClinicDay, today: string, filter: Filter) {
  const logged = [...new Set([...day.bouts, ...day.visits])]
  const matches = logged.filter(f => !filter || f.type === filter)
  const types = [...new Set(day.bouts.map(f => f.type).filter(t => t !== 'checkup' && (!filter || filter === t)))]
  const level = filter && worstLevel(day.bouts.filter(f => f.type === filter))
  const description = logged.map(f => [
    typeNames[f.type], f.name, day.bouts.includes(f) && f.level,
    day.visits.includes(f) && f.type !== 'checkup' && 'Doctor’s visit',
  ].filter(Boolean).join(' · ')).join(' / ') || (day.date > today ? 'Still to come' : 'No entry')
  const empty = day.date > today ? 'future' : logged.length && !matches.length ? 'excluded' : ''
  const symbol = (
    <span className={`day-symbol${day.date === today ? ' is-today' : ''}`} aria-hidden="true">
      {types.length > 1 ? (
        <span className="split">{types.map(type => <TypeMark type={type} key={type} />)}</span>
      ) : types.length ? (
        <TypeMark type={types[0]} className={filter ? level || 'unknown' : ''} />
      ) : <i className={'mark ' + empty} />}
      {!!day.visits.length && <TypeMark type="checkup" />}
    </span>
  )
  return { date: day.date, matches, description, symbol }
}

function Month({ days, today, filter }: { days: ClinicDay[]; today: string; filter: Filter }) {
  const [selected, select] = useState(0)
  const dialog = useRef<HTMLDialogElement>(null)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (open) dialog.current?.showModal()
  }, [open])
  const name = dateLabel(days[0].date, { month: 'long' })
  const grid = days.map(day => dayInfo(day, today, filter))
  const count = new Set(grid.flatMap(day => day.matches)).size
  const weekday = new Date(days[0].date + 'T12:00:00').getDay() || 7
  const current = days.some(day => day.date === today)
  const title = name + ' ' + today.slice(0, 4) + (filter ? ' · ' + typeNames[filter] : '')
  return (
    <>
      <button
        className={'clinic-month' + (current ? ' current' : '')}
        aria-label={name + ', ' + entryCount(count) + (filter ? ', ' + typeNames[filter] : '')}
        aria-haspopup="dialog"
        onClick={() => {
          select(Math.max(0, grid.findIndex(day => day.matches.length)))
          setOpen(true)
        }}
      >
        {name.slice(0, 3)}
        <span className="month-dots">
          {grid.map(({ date, symbol }, i) => (
            <span key={date} style={!i ? { gridColumnStart: weekday } : undefined}>{symbol}</span>
          ))}
        </span>
      </button>
      {open && (
        <dialog ref={dialog} className="clinic-dialog" aria-label={title} onClose={() => setOpen(false)}>
          <header className="sheet-header">
            <h2>{title}</h2>
            <button aria-label="Close month" onClick={() => dialog.current?.close()}><X /></button>
          </header>
          <div className="month-days">
            {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => <span key={d}>{d}</span>)}
            {grid.map(({ date, description, symbol }, i) => (
              <button
                key={date}
                style={!i ? { gridColumnStart: weekday } : undefined}
                aria-label={dateLabel(date) + ', ' + description}
                aria-pressed={selected === i}
                onClick={() => select(i)}
              >
                <small>{dateLabel(date, { weekday: 'short' })}</small>{i + 1}{symbol}
              </button>
            ))}
          </div>
          <div className="day-note" aria-live="polite">
            <strong>{dateLabel(grid[selected].date)}</strong>
            <p>{grid[selected].description}</p>
          </div>
        </dialog>
      )}
    </>
  )
}

function ClinicEntry({ feeling: f, year, meals, edit }: {
  feeling: Feeling
  year: string
  meals: Entry[]
  edit: ClinicProps['edit']
}) {
  const [open, setOpen] = useState(false)
  const before = open && cameBefore(f, meals)
  const fullDate = (day: string) => dateLabel(day, { day: 'numeric', month: 'short', year: 'numeric' })
  return (
    <details onToggle={e => setOpen(e.currentTarget.open)}>
      <summary>
        <TypeMark type={f.type} />
        <span><strong>{f.name}</strong> · {dateLabel(f.date)}{!f.date.startsWith(year) && ' ' + f.date.slice(0, 4)}{f.level && ' · ' + f.level}</span>
      </summary>
      <div className="clinic-note">
        <p><strong>{typeNames[f.type]}</strong> · {fullDate(f.date)}{f.time && ' · ' + displayTime(f.time)}
          {f.date !== f.last_day && ' to ' + fullDate(f.last_day)}</p>
        {f.doctor && f.type !== 'checkup' && <p>Doctor’s visit · {fullDate(f.doctor)}</p>}
        {f.mc_days != null && <p>Medical leave · {f.mc_days} {f.mc_days === 1 ? 'day' : 'days'}</p>}
        {f.cents != null && <p>Medical bill · {money(f.cents)}</p>}
        {f.medicine && <p>Medicine · {f.medicine}</p>}
        {f.note && <p>{f.note}</p>}
        {before && (
          <div className="before">
            <div className="section-heading"><h3>What came before</h3><small>Suspects, not proof</small></div>
            <small>{f.time ? 'Meals and drinks in the previous 24 hours' : 'That day and the day before · start time unknown'}</small>
            {!before.length ? <p>No meals or drinks logged.</p> : (
              <ul>{before.map(m => (
                <li key={m.id}>{m.name}<small>{dateLabel(m.date)} · {displayTime(m.time)}</small></li>
              ))}</ul>
            )}
          </div>
        )}
        <button className="inline" onClick={() => edit(f)}>View entry</button>
      </div>
    </details>
  )
}

function Year({ feelings, meals, today, edit }: {
  feelings: Feeling[]; meals: Entry[]; today: string; edit: ClinicProps['edit']
}) {
  const [filter, setFilter] = useState<Filter>(null)
  const [all, setAll] = useState(false)
  const firstChoice = useRef<HTMLButtonElement>(null)
  function choose(type: Filter) {
    setFilter(type === filter ? null : type)
    setAll(false)
  }
  const { year, months, records, bills } = clinicYear(feelings, today)
  const visible = records.filter(f => !filter || f.type === filter)
  return (
    <div className="columns">
      <section className="panel">
        <div className="section-heading">
          <h2>{today.endsWith('12-31') ? 'Your ' + year : year + ' so far'}</h2>
          <span className="clinic-count">{entryCount(records.length)}</span>
        </div>
        {bills.cents > 0 && <p className="hint">Medical bills · {money(bills.cents)} across {entryCount(bills.count)}</p>}
        <p className="hint">Tap a month for a closer look. I’m still learning about seasons.</p>
        <div className="clinic-months" role="group" aria-label="Open a month">
          {months.map(days => <Month key={days[0].date} days={days} today={today} filter={filter} />)}
        </div>
        <div className="clinic-key">
          <span><i className="mark" />No entry</span>
          {!today.endsWith('12-31') && <span><i className="mark future" />Still to come</span>}
          <span><TypeMark type="checkup" />Doctor’s visit or check-up</span>
          {filter ? <span><i className="mark excluded" />Other entries</span> :
            <span><i className="split"><TypeMark type="head" /><TypeMark type="tummy" /></i>Multiple types</span>}
        </div>
        <div className="section-heading filter-title">
          <h3>Entries by type</h3>
          {filter && <button className="show-all" onClick={() => { choose(null); firstChoice.current?.focus() }}>Show all</button>}
        </div>
        <div className="clinic-filters" role="group" aria-label="Filter the year and entries by type">
          {feelingTypes.map((type, i) => (
            <button key={type} ref={!i ? firstChoice : undefined} aria-pressed={filter === type} onClick={() => choose(type)}>
              <TypeMark type={type} />{typeNames[type]}<b>{records.filter(f => f.type === type).length}</b>
            </button>
          ))}
        </div>
        {filter && filter !== 'checkup' && (
          <div className="clinic-key">
            {[...levels, 'unknown'].map(level => <span key={level}><TypeMark type={filter} className={level} />{level}</span>)}
          </div>
        )}
        {weekdayCounts(visible, year).map(({ type, day, count, total }) => (
          <p key={type + day}>{typeNames[type]} · {count} of {total} bouts started on a {day}.</p>
        ))}
      </section>
      <section className="panel">
        <h2 aria-live="polite">{filter ? typeNames[filter] + ' entries' : 'Entries'}</h2>
        {!visible.length && <p>{filter ? 'No entries of this type yet.' : 'No entries this year yet.'}</p>}
        {(all ? visible : visible.slice(0, 5)).map(f => <ClinicEntry key={f.id} feeling={f} year={year} meals={meals} edit={edit} />)}
        {visible.length > 5 && (
          <button className="show-all more" aria-expanded={all} onClick={() => setAll(!all)}>
            {all ? 'Show fewer' : 'Show all ' + entryCount(visible.length)}
          </button>
        )}
      </section>
    </div>
  )
}

export function Clinic({ diary, now, children, ...props }: ClinicProps & { now: Date; children: React.ReactNode }) {
  const { today, edit } = props
  const going = ongoing(diary.feelings, today)
  const line = doctorMessage(diary, today)
  const level = worstLevel(going)
  const { className, shake, settle } = useShake()
  return (
    <div className="clinic">
      <div className="hero">
        {children}
        <div className="doctor">
          <button
            type="button"
            className={className ? 'portrait ' + className : 'portrait'}
            aria-label="Dr. Siew Mai"
            onClick={shake}
            onAnimationEnd={settle}
          >
            <img src={doctorPicture(diary, today, now)} alt="" />
            {level && <span className={'glow ' + level} />}
          </button>
          {line && <div className="bubble">{line}</div>}
        </div>
      </div>
      {!diary.feelings ? <p className="panel" role="status">Your feelings couldn’t be loaded. Try again when you’re connected.</p> : (
        <>
          <section className="panel" aria-live="polite">
            <h2>Right now</h2>
            {going.length ? <Ongoing feelings={going} {...props} /> : <p>Nothing marked as ongoing.</p>}
          </section>
          <Year feelings={diary.feelings} meals={diary.entries} today={today} edit={edit} />
        </>
      )}
    </div>
  )
}
