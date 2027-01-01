import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Heart, Search, Trash2 } from 'lucide-react'
import { parseBackup } from './backup'
import { OfflineError, type Added } from './cloud'
import { autosave, type SaveState } from './autosave'
import { shiftDate, summarise, type Diary, type Entry, type Feeling, type Preferences } from './diary'
import { DayList } from './FeelingList'
import { midSentence, toAskAbout, typeNames } from './feelings'
import { ReminderSettings } from './ReminderSettings'
import { Cards } from './MoneyForms'
import type { Card } from './money'
import { dateLabel, displayTime, metrics, money, totalText, type Metric } from './summary'

export function Journal({ entries, feelings, today, editMeal, editFeeling }: {
  entries: Entry[]
  feelings?: Feeling[]
  today: string
  editMeal: (entry: Entry) => void
  editFeeling: (feeling: Feeling) => void
}) {
  const [search, setSearch] = useState('')
  const found = (...text: string[]) => text.join(' ').toLowerCase().includes(search.trim().toLowerCase())
  const matches = entries.filter((e) => found(e.name, e.note))
  // Each bout is listed once, on the day it began.
  const felt = (feelings ?? []).filter((f) => found(f.name, f.note, f.medicine, typeNames[f.type]))
  const days = [...new Set([...matches, ...felt].map((e) => e.date))].sort((a, b) => b.localeCompare(a))
  const empty = !entries.length && !feelings?.length
  const bao = <img src="/bao-company.webp" alt="" />
  return (
    <section className="panel journal">
      <div className="section-heading">
        <h1>Journal</h1>
        {!empty && bao}
      </div>
      {!feelings && <p>Your feelings couldn’t be loaded, so only meals are here.</p>}
      <label className="search">
        <Search size={19} />
        <input
          type="search"
          placeholder="Find a meal, drink or feeling"
          aria-label="Search diary"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </label>
      {empty ? (
        <div className="journal-empty">
          {bao}
          <p>Your meals will appear here as you log them.</p>
        </div>
      ) : (
        !days.length && <p>No matches. Try another name.</p>
      )}
      {days.map((d) => (
        <section className="group" key={d}>
          <h3>{dateLabel(d, { day: 'numeric', month: 'short', year: 'numeric', weekday: 'short' })}</h3>
          <DayList
            meals={matches.filter((e) => e.date === d)}
            feelings={felt.filter((f) => f.date === d)}
            day={d}
            today={today}
            editMeal={editMeal}
            editFeeling={editFeeling}
          />
        </section>
      ))}
    </section>
  )
}

export function weekDays(day: string) {
  const weekday = new Date(day + 'T12:00:00').getDay()
  return Array.from({ length: 7 }, (_, i) => shiftDate(day, i - ((weekday + 6) % 7)))
}

export function Trends({ entries, today, visit }: { entries: Entry[]; today: string; visit: (day: string) => void }) {
  return (
    <section className="panel trends">
      <h1>Trends</h1>
      <FoodTrends entries={entries} today={today} visit={visit} />
    </section>
  )
}

function FoodTrends({ entries, today, visit }: { entries: Entry[]; today: string; visit: (day: string) => void }) {
  const [offset, setOffset] = useState(0)
  const [metric, setMetric] = useState<Metric>('kcal')
  const days = weekDays(shiftDate(today, offset))
  const selected = entries.filter((e) => days.includes(e.date))
  const totals = summarise(selected)
  const daily = days.map((day) => summarise(selected.filter((e) => e.date === day)))
  const max = Math.max(1, ...daily.map((t) => t[metric].value ?? 0))
  const count = new Set(selected.map((e) => e.date)).size
  return (
    <>
      <div className="section-heading">
        <label htmlFor="food-measure">Measure</label>
        <select
          id="food-measure"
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
      <div className="trend-total">
        <div>
          <h2>{totalText(totals, metric)}</h2>
          <p>
            {metrics[metric][0]} across {count} {count === 1 ? 'day' : 'days'} with logs
          </p>
        </div>
        <img src="/bao-dashboard.webp" alt="" />
      </div>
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
    </>
  )
}

type SettingsProps = {
  diary: Diary
  viewOnly: boolean
  signOut: () => void
  save: (prefs: Preferences) => Promise<void>
  remove: (id: string) => Promise<void>
  restore: (file: Diary) => Promise<Added>
  saveCard: (card: Card) => Promise<void>
}

/** Mentions feelings and money only when there are some. */
function counts(meals: number, favourites: number, feelings = 0, expenses = 0, bills = 0) {
  const count = (n: number, noun: string) => (n ? [`${n} ${noun}${n === 1 ? '' : 's'}`] : [])
  const always = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`
  const all = [
    always(meals, 'meal'), always(favourites, 'favourite'),
    ...count(feelings, 'feeling'), ...count(expenses, 'expense'), ...count(bills, 'regular bill'),
  ]
  return `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`
}

function DiaryFiles({ diary, viewOnly, restore }: Pick<SettingsProps, 'diary' | 'viewOnly' | 'restore'>) {
  const { entries, favourites, preferences, feelings, money } = diary
  const picker = useRef<HTMLInputElement>(null)
  const choose = useRef<HTMLButtonElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)
  const [pending, setPending] = useState<Diary>()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const canChoose = !viewOnly && !busy && !pending

  useEffect(() => {
    if (busy) return
    if (pending) cancel.current?.focus()
    else if (message || error) choose.current?.focus()
  }, [busy, pending, message, error])

  async function check(file: File) {
    setBusy(true)
    setError('')
    setMessage('Checking your file…')
    try {
      const text = await file.text()
      setPending(parseBackup(text))
    } catch (reason) {
      setError(reason instanceof Error && !(reason instanceof DOMException)
        ? reason.message : 'Couldn’t open this file. Please choose it again.')
    } finally {
      setMessage('')
      setBusy(false)
    }
  }

  function cancelRestore() {
    setPending(undefined)
    setError('')
    setMessage('Restore cancelled.')
  }

  async function confirm() {
    if (!pending || busy || viewOnly) return
    setBusy(true)
    setError('')
    setMessage('Restoring your diary…')
    try {
      const added = await restore(pending)
      const skipped = added.skipped.length ? ` Couldn’t add ${added.skipped.join(', ')}.` : ''
      setPending(undefined)
      setMessage(`Added ${counts(added.entries, added.favourites, added.feelings, added.expenses, added.bills)}.${skipped}`)
    } catch (reason) {
      setMessage('')
      setError(reason instanceof OfflineError
        ? 'Lost the connection. Restoring again is safe.'
        : 'Couldn’t finish restoring your diary. Restoring again is safe.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="diary-files">
      <a
        className="inline"
        download="bellyabs-diary.json"
        href={'data:application/json;charset=utf-8,' + encodeURIComponent(JSON.stringify({ entries, favourites, preferences, feelings, money }))}
      >
        Download diary (JSON)
      </a>
      {!feelings && <p>Your feelings couldn’t be loaded, so this file leaves them out.</p>}
      {!money && <p>Your money records couldn’t be loaded, so this file leaves them out.</p>}
      {money && !money.rates && <p>Your card rates couldn’t be loaded, so this file leaves them out.</p>}
      <input
        hidden
        ref={picker}
        type="file"
        accept=".json,application/json"
        disabled={!canChoose}
        onChange={(event) => {
          const file = event.currentTarget.files?.[0]
          event.currentTarget.value = ''
          if (file && canChoose) void check(file)
        }}
      />
      <button ref={choose} className="inline" disabled={!canChoose} onClick={() => picker.current?.click()}>
        Restore from a file
      </button>
      <div role="status" id="restore-status">
        {message || (pending && (
          <>This file has {counts(pending.entries.length, pending.favourites.length, pending.feelings?.length, pending.money?.expenses.length, pending.money?.bills.length)}. Missing ones will be added. Nothing is replaced.</>
        ))}
      </div>
      {error && <div role="alert">{error}</div>}
      {pending && (
        <div className="restore-actions">
          <button ref={cancel} disabled={busy} aria-describedby="restore-status" onClick={cancelRestore}>
            Cancel
          </button>
          <button className="primary" disabled={viewOnly || busy} aria-describedby="restore-status" onClick={confirm}>
            Restore
          </button>
        </div>
      )}
    </div>
  )
}

const saveNotes: Record<SaveState, string> = {
  saving: 'Saving…',
  saved: 'Saved.',
  failed: 'Couldn’t save your changes.',
}

export function Settings({ diary, viewOnly, signOut, save, remove, restore, saveCard }: SettingsProps) {
  const [confirming, setConfirming] = useState(false)
  const { favourites, preferences } = diary
  // A restore can fill in preferences while this page is open. Keep any unsaved edits.
  const [draft, setDraft] = useState<{ name?: string; month?: string; day?: string; quiet?: boolean }>({})
  const {
    name = preferences.name,
    month = preferences.birthday.slice(0, 2),
    day = preferences.birthday.slice(3),
    quiet = preferences.quiet,
  } = draft
  const [keptFavourite, setKeptFavourite] = useState(false)
  const [state, setState] = useState<SaveState>()
  // The saver outlives a render, so it always asks for the newest way to save.
  const latest = useRef({ save, viewOnly })
  useEffect(() => {
    latest.current = { save, viewOnly }
  })
  const [saver] = useState(() =>
    autosave<Preferences>(async (value) => {
      if (latest.current.viewOnly) throw new Error('View only')
      await latest.current.save(value)
    }, setState),
  )
  useEffect(() => {
    const flush = () => void saver.flush()
    document.addEventListener('visibilitychange', flush) // a phone may close the app without another word
    return () => {
      document.removeEventListener('visibilitychange', flush)
      flush()
    }
  }, [saver])
  function change(edit: typeof draft) {
    const next = { name, month, day, quiet, ...edit }
    setDraft({ ...draft, ...edit })
    setState(undefined)
    // Half a birthday isn't saved. The last whole one stays until there is a day too.
    const whole = next.day ? `${next.month}-${next.day}` : preferences.birthday
    saver.change({ name: next.name.trim(), birthday: next.month ? whole : '', quiet: next.quiet })
  }
  let note = state ? saveNotes[state] : 'Changes save by themselves.'
  if (month && !day) note = 'Pick a day to save your birthday.'
  const days = month ? new Date(2000, Number(month), 0).getDate() : 31
  const padded = (n: number) => String(n).padStart(2, '0')
  return (
    <section className="panel settings">
      <h1>You</h1>
      <form
        onBlur={() => void saver.flush()}
        onSubmit={(e) => {
          e.preventDefault()
          void saver.flush()
        }}
      >
        <label>
          What should Bao call you?
          <input
            disabled={viewOnly}
            placeholder="First name (optional)"
            maxLength={24}
            value={name}
            onChange={(e) => change({ name: e.target.value })}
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
            onChange={(e) => change({ month: e.target.value, day: '' })}
          >
            <option value="">No birthday</option>
            {Array.from({ length: 12 }, (_, i) => (
              <option value={padded(i + 1)} key={i}>
                {new Date(2000, i, 1).toLocaleString('en', { month: 'long' })}
              </option>
            ))}
          </select>
          <select
            disabled={viewOnly || !month}
            aria-label="Birthday day"
            value={day}
            onChange={(e) => change({ month, day: e.target.value })}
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
            onChange={(e) => change({ quiet: e.target.checked })}
          />
          Keep Bao quiet
        </label>
        <output>{note}</output>
        {state === 'failed' && (
          <button
            type="button"
            className="primary"
            disabled={viewOnly}
            onClick={() => {
              change({})
              void saver.flush()
            }}
          >
            Try again
          </button>
        )}
      </form>
      <ReminderSettings viewOnly={viewOnly} />
      <Cards cards={diary.money?.cards} viewOnly={viewOnly} save={saveCard} />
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
            onClick={() => {
              setKeptFavourite(false)
              remove(f.id).catch(() => setKeptFavourite(true))
            }}
          >
            <Trash2 size={18} />
          </button>
        </div>
      ))}
      {keptFavourite && <p role="alert">Couldn’t remove that favourite. Try again.</p>}
      <h3>Your data</h3>
      <p>Your diary is saved online behind your login. Download a copy now and then.</p>
      <DiaryFiles diary={diary} viewOnly={viewOnly} restore={restore} />
      <div className="sign-out">
        {confirming ? (
          <>
            <p role="status">
              Sign out and clear the saved copy on this device? Any meals first kept in this browser stay here.
            </p>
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

/** `going` is what is bothering the person today. Bao asks about it once a day, and never teases about it. */
export function baoMessage(items: Entry[], prefs: Preferences, date: string, line?: string, going: Feeling[] = []) {
  if (prefs.quiet) return 'I’m here if you need me.'
  if (prefs.birthday === date.slice(5))
    return 'Happy birthday' + (prefs.name ? ', ' + prefs.name : '') + '! I brought the party hat. 🎉'
  if (line) return line
  const ask = toAskAbout(going, date)
  if (ask)
    return ask.name.length > 40
      ? 'Feeling any better today? I kept your blanket warm.'
      : `Any news on the ${midSentence(ask.name)}? I kept your blanket warm.`
  if (going.some((f) => f.last_day === date)) return 'Rest up. I’ll stay right here with the soup.'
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
