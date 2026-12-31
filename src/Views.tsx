import { useState } from 'react'
import { ChevronLeft, ChevronRight, Heart, Search, Trash2 } from 'lucide-react'
import { shiftDate, summarise, type Diary, type Entry, type Preferences } from './diary'
import { dateLabel, displayTime, MealList, metrics, money, totalText, type Metric } from './summary'

export function Journal({ entries, edit }: { entries: Entry[]; edit: (entry: Entry) => void }) {
  const [search, setSearch] = useState('')
  const matches = entries.filter((e) =>
    (e.name + ' ' + e.note).toLowerCase().includes(search.trim().toLowerCase()),
  )
  const days = [...new Set(matches.map((e) => e.date))]
  return (
    <section className="panel">
      <h1>Journal</h1>
      <label className="search">
        <Search size={19} />
        <input
          type="search"
          placeholder="Find a meal or drink"
          aria-label="Search diary"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </label>
      {!matches.length && (
        <p>
          {search ? 'No matches. Try another name.' : 'Your meals will appear here as you log them.'}
        </p>
      )}
      {days.map((d) => (
        <section className="group" key={d}>
          <h3>{dateLabel(d, { day: 'numeric', month: 'short', year: 'numeric', weekday: 'short' })}</h3>
          <MealList items={matches.filter((e) => e.date === d)} edit={edit} />
        </section>
      ))}
    </section>
  )
}

export function weekDays(day: string) {
  const weekday = new Date(day + 'T12:00:00').getDay()
  return Array.from({ length: 7 }, (_, i) => shiftDate(day, i - ((weekday + 6) % 7)))
}

export function Trends({
  entries,
  today,
  visit,
}: {
  entries: Entry[]
  today: string
  visit: (day: string) => void
}) {
  const [offset, setOffset] = useState(0)
  const [metric, setMetric] = useState<Metric>('kcal')
  const days = weekDays(shiftDate(today, offset))
  const selected = entries.filter((e) => days.includes(e.date))
  const totals = summarise(selected)
  const daily = days.map((day) => summarise(selected.filter((e) => e.date === day)))
  const max = Math.max(1, ...daily.map((t) => t[metric].value ?? 0))
  const count = new Set(selected.map((e) => e.date)).size
  return (
    <section className="panel trends">
      <div className="section-heading">
        <h1>Trends</h1>
        <select
          aria-label="Measure"
          value={metric}
          onChange={(e) => setMetric(e.target.value as Metric)}
        >
          {Object.entries(metrics).map(([k, [label]]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>
      </div>
      <div className="week">
        <button aria-label="Previous week" onClick={() => setOffset(offset - 7)}>
          <ChevronLeft />
        </button>
        <b>
          {dateLabel(days[0], { day: 'numeric', month: 'short' })} –{' '}
          {dateLabel(days[6], { day: 'numeric', month: 'short', year: 'numeric' })}
        </b>
        <button disabled={offset === 0} aria-label="Next week" onClick={() => setOffset(offset + 7)}>
          <ChevronRight />
        </button>
      </div>
      <h2>{totalText(totals, metric)}</h2>
      <p>
        {metrics[metric][0]} across {count} {count === 1 ? 'day' : 'days'} with logs
      </p>
      <div className="chart">
        {days.map((day, i) => {
          const value = daily[i][metric].value
          return (
            <button
              key={day}
              onClick={() => visit(day)}
              aria-label={day + ' · ' + totalText(daily[i], metric)}
            >
              <small>
                {totalText(daily[i], metric)
                  .replace(/ (mg|kcal|g)/, '')
                  .replace('S$', '')}
              </small>
              <span>
                <i style={{ height: value === null ? 0 : Math.max(1, (value / max) * 100) + '%' }} />
              </span>
              {dateLabel(day, { weekday: 'short' })}
            </button>
          )
        })}
      </div>
      <p className="hint">
        Tap a day to see its entries. Totals reflect only what you logged. A dash means no data and *
        means some values are missing.
      </p>
      <h3>Week in review</h3>
      <div className="review">
        <div>
          <small>Entries</small>
          <b>{selected.length}</b>
        </div>
        <div>
          <small>Caffeine</small>
          <b>{totalText(totals, 'caffeine')}</b>
        </div>
        <div>
          <small>Spent</small>
          <b>{totalText(totals, 'cents')}</b>
        </div>
      </div>
    </section>
  )
}

type SettingsProps = {
  diary: Diary
  viewOnly: boolean
  signOut: () => void
  save: (prefs: Preferences) => Promise<void>
  remove: (id: string) => Promise<void>
}
export function Settings({ diary, viewOnly, signOut, save, remove }: SettingsProps) {
  const [confirming, setConfirming] = useState(false)
  const { entries, favourites, preferences } = diary
  const [name, setName] = useState(preferences.name)
  const [month, setMonth] = useState(preferences.birthday.slice(0, 2))
  const [day, setDay] = useState(preferences.birthday.slice(3))
  const [quiet, setQuiet] = useState(preferences.quiet)
  const [message, setMessage] = useState('')
  const days = month ? new Date(2000, Number(month), 0).getDate() : 31
  const padded = (n: number) => String(n).padStart(2, '0')
  return (
    <section className="panel settings">
      <h1>You</h1>
      <form
        onChange={() => setMessage('')}
        onSubmit={async (e) => {
          e.preventDefault()
          if (viewOnly) return
          try {
            await save({ name: name.trim(), birthday: month ? month + '-' + day : '', quiet })
            setMessage('Preferences saved.')
          } catch {
            setMessage('Couldn’t save your preferences. Try again.')
          }
        }}
      >
        <label>
          What should Bao call you?
          <input
            disabled={viewOnly}
            placeholder="First name (optional)"
            maxLength={24}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <div>
          <b>Birthday</b>
          <p>Get a birthday greeting and a day off from nudges.</p>
        </div>
        <div className="birthday">
          <select
            disabled={viewOnly}
            aria-label="Birthday month"
            value={month}
            onChange={(e) => {
              setMonth(e.target.value)
              setDay('')
            }}
          >
            <option value="">No birthday</option>
            {Array.from({ length: 12 }, (_, i) => (
              <option value={padded(i + 1)} key={i}>
                {new Date(2000, i, 1).toLocaleString('en', { month: 'long' })}
              </option>
            ))}
          </select>
          <select
            required={!!month}
            disabled={viewOnly || !month}
            aria-label="Birthday day"
            value={day}
            onChange={(e) => setDay(e.target.value)}
          >
            <option value="">Day</option>
            {Array.from({ length: days }, (_, i) => (
              <option value={padded(i + 1)} key={i}>
                {i + 1}
              </option>
            ))}
          </select>
        </div>
        <label className="quiet">
          <input
            type="checkbox"
            disabled={viewOnly}
            checked={quiet}
            onChange={(e) => setQuiet(e.target.checked)}
          />
          Keep Bao quiet
        </label>
        <button className="primary" disabled={viewOnly}>Save preferences</button>
        {message && <div role="status">{message}</div>}
      </form>
      <h3>
        <Heart size={18} /> Favourites
      </h3>
      {favourites.length === 0 && <p>Tick “Save as favourite” on a meal to add it here.</p>}
      {favourites.map((f) => (
        <div className="fav" key={f.id}>
          <b>{f.name}</b>
          <button
            disabled={viewOnly}
            aria-label={'Remove ' + f.name + ' from favourites'}
            onClick={() => remove(f.id).catch(() => setMessage('Couldn’t remove favourite.'))}
          >
            <Trash2 size={18} />
          </button>
        </div>
      ))}
      <h3>Your data</h3>
      <p>Your diary is saved online behind your login. Download a copy now and then.</p>
      <a
        className="inline"
        download="bellyabs-diary.json"
        href={'data:application/json;charset=utf-8,' + encodeURIComponent(JSON.stringify({ entries, favourites, preferences }))}
      >
        Download diary (JSON)
      </a>
      <div className="sign-out">
        {confirming ? (
          <>
            <p role="status">Sign out and clear the saved copy on this device?</p>
            <button onClick={() => setConfirming(false)}>Cancel</button>
            <button className="primary" onClick={signOut}>Confirm sign out</button>
          </>
        ) : (
          <button className="inline" onClick={() => setConfirming(true)}>Sign out</button>
        )}
      </div>
    </section>
  )
}

export function baoMessage(items: Entry[], prefs: Preferences, date: string) {
  if (prefs.quiet) return 'I’m here if you need me.'
  if (prefs.birthday === date.slice(5))
    return 'Happy birthday' + (prefs.name ? ', ' + prefs.name : '') + '! I brought the party hat. 🎉'
  if (!items.length)
    return prefs.name
      ? 'Hi, ' + prefs.name + '! What’s on the menu?'
      : 'Hi, I’m Bao! What’s on the menu today?'
  if (/xiao\s*long\s*bao/i.test(items[0].name)) return 'Eh… those are my cousins. 🥟'
  if (items[0].kind === 'drink') return 'Cheers! I’ll stick to my soup.'
  return items.length === 1
    ? 'First bite logged. Looking good!'
    : 'Diary up to date. Time for a little breather.'
}

export function AskBao({ entries, day }: { entries: Entry[]; day: string }) {
  const [answer, setAnswer] = useState('')
  const items = entries.filter((e) => e.date === day)
  const week = weekDays(day)
  const drinks = entries.filter((e) => week.includes(e.date) && e.kind === 'drink')
  const spending = summarise(drinks).cents
  const gaps = items.filter((e) => e.cents === null || e.kcal === null).map((e) => e.name)
  const latest = items.find((e) => e.caffeine && e.caffeine > 0)
  const questions = [
    [
      'When was my last caffeine?',
      latest
        ? latest.name +
          ' at ' +
          displayTime(latest.time) +
          '. That’s the latest entry with recorded caffeine that day.'
        : 'I don’t have a caffeine amount above zero for this day.',
    ],
    [
      'What did I spend on drinks this week?',
      spending.value === null
        ? 'No drink prices logged this week.'
        : money(spending.value) +
          ' in logged drink prices.' +
          (spending.missing ? ' Some drinks have no price.' : ''),
    ],
    [
      'Any gaps in my log?',
      !items.length
        ? 'No entries for this day yet.'
        : gaps.length
          ? 'Missing a price or energy value for ' + gaps.join(', ') + '.'
          : 'All your entries have a price and energy value.',
    ],
  ]
  return (
    <div className="ask">
      <p>{dateLabel(day)}</p>
      {questions.map(([q, response]) => (
        <button key={q} onClick={() => setAnswer(response)}>
          {q}
          <ChevronRight size={17} />
        </button>
      ))}
      <p role="status">{answer}</p>
    </div>
  )
}
