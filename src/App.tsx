import { version } from '../package.json'
import { DiaryCalendar } from './DiaryCalendar'
import { useCallback, useEffect, useRef, useState } from 'react'
import { BookOpen, House, MessageCircle, Plus, UserRound, X } from 'lucide-react'
import { baoIsLifting, useLastAnswer, useTraining } from './training'
import { baoNow } from './friends'
import { Home, LogChoices, WeekTotals } from './HomeView'
import { AskKow, MoneyPage, MonthPage } from './MoneyView'
import { BillForm, ExpenseForm, type BillDraft, type ExpenseDraft } from './MoneyForms'
import type { Expense, Spend } from './money'
import { Clinic } from './ClinicView'
import { doctorPicture } from './clinic'
import {
  blankEntry, blankFeeling, localDate, newRecord, repeatEntry, withFeelings, withMoney, type Diary, type Entry, type Feeling,
} from './diary'
import {
  moveBrowserDiary,
  putEntry,
  putFeeling,
  putPreferences,
  putExpense,
  removeExpense,
  putBill,
  removeBill,
  putCard,
  putMileValue,
  readDiary,
  removeEntry,
  removeFavourite,
  removeFeeling,
  restoreDiary,
  signOut,
} from './store'
import { OfflineError, SESSION_KEY, SignInNeeded, type Added } from './cloud'
import { SignIn } from './SignIn'
import { watchVersions } from './update'
import { EntryForm } from './EntryForm'
import { FeelingForm, type FeelingDraft } from './FeelingForm'
import { DayList, Ongoing } from './FeelingList'
import { covers, ongoing } from './feelings'
import { Summary, QuickAdd, Details, dateLabel, quickMeals } from './summary'
import { Journal } from './JournalView'
import { Trends, Settings, AskBao } from './Views'

type Page = 'Home' | 'Today' | 'Clinic' | 'Money' | 'Month' | 'Journal' | 'Trends' | 'You' // Today is Bao’s page, Clinic the doctor’s
type Panel =
  | { title: 'Add entry'; entry: Entry; feeling?: FeelingDraft; felt?: boolean } // with both, the person picks one
  | { title: 'Edit entry'; entry: Entry }
  | { title: 'Edit entry'; feeling: Feeling }
  | { title: 'Add expense' | 'Edit expense'; expense: ExpenseDraft }
  | { title: 'Add regular bill' | 'Edit regular bill'; bill: BillDraft }
  | { title: 'Ask Bao' | 'Ask Har Kow' | 'Daily details' | 'What happened?' | 'Your week' }
const warmSheets = new Set<Panel['title']>([
  'What happened?', 'Your week', 'Ask Har Kow', 'Add expense', 'Edit expense', 'Add regular bill', 'Edit regular bill',
])
const tabs = [
  ['Home', House],
  ['Journal', BookOpen],
  ['You', UserRound],
] as const

function Navigation({ page, go, add, viewOnly }: {
  page: Page
  go: (p: Page) => void
  add: () => void
  viewOnly: boolean
}) {
  const links = tabs.map(([label, Icon]) => (
    <button key={label} aria-current={page === label ? 'page' : undefined} onClick={() => go(label)}>
      <Icon size={23} strokeWidth={2.3} />
      {label}
    </button>
  ))
  return (
    <nav aria-label="Main">
      {links.slice(0, 1)}
      <button className="primary add" aria-label="Add entry" disabled={viewOnly} onClick={add}>
        <Plus size={26} strokeWidth={3} />
        <span>Log</span>
      </button>
      {links.slice(1)}
    </nav>
  )
}

function Sheet({
  panel,
  close,
  saving,
  children,
}: {
  panel: Panel
  close?: () => void
  saving: boolean // stay open, so a failed save is seen
  children: React.ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const dismiss = saving ? undefined : close
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  // A choice on one sheet can swap in the next, which takes away the button that had focus.
  useEffect(() => {
    if (!ref.current!.contains(document.activeElement)) heading.current!.focus()
  }, [panel.title])
  return (
    <dialog
      ref={ref}
      className={warmSheets.has(panel.title) ? 'warm' : undefined}
      aria-labelledby="sheet-title"
      onCancel={(event) => dismiss ? dismiss() : event.preventDefault()}
      // Browsers close a dialog on a second Escape whatever the page says.
      onClose={(event) => dismiss ? dismiss() : event.currentTarget.showModal()}
      onClick={(e) => {
        if (e.target === e.currentTarget) dismiss?.()
      }}
    >
      <div>
        <header className="sheet-header">
          <h2 id="sheet-title" ref={heading} tabIndex={-1}>{panel.title}</h2>
          {close && <button aria-label="Close" disabled={saving} onClick={close}><X /></button>}
        </header>
        {children}
      </div>
    </dialog>
  )
}

/** One log button for both. Each form keeps what was typed while the other is showing. */
function Either({ meal, feeling, busy, start }: {
  meal: React.ReactNode
  feeling: React.ReactNode
  busy: boolean
  start?: boolean // open on the feeling side
}) {
  const [felt, setFelt] = useState(start)
  return (
    <>
      <div className="either" role="group" aria-label="What happened">
        <button aria-pressed={!felt} disabled={busy} onClick={() => setFelt(felt && false)}>Ate something</button>
        <button aria-pressed={!!felt} disabled={busy} onClick={() => setFelt(true)}>Feeling something</button>
      </div>
      <div hidden={felt}>{meal}</div>
      {felt !== undefined && <div hidden={!felt}>{feeling}</div>}
    </>
  )
}

type Snapshot = Awaited<ReturnType<typeof readDiary>>

/** Reports the one-time move of meals that were kept in this browser. */
function MoveNote({ moved, retry, dismiss }: {
  moved: Added | 'waiting'
  retry: () => void
  dismiss: () => void
}) {
  if (moved === 'waiting')
    return (
      <div className="diary-status" role="status">
        <div>The meals saved in this browser haven’t moved online yet. They’re safe here.</div>
        <button onClick={retry}>Move them now</button>
      </div>
    )
  const count = (n: number, one: string) => (n ? [`${n} ${one}${n === 1 ? '' : 's'}`] : [])
  const what = [...count(moved.entries, 'meal'), ...count(moved.favourites, 'favourite')].join(' and ')
  return (
    <div className="diary-status" role="status">
      <div>
        {what && <div>{`Moved ${what} from this browser.`}</div>}
        {moved.skipped.length > 0 && (
          <div>
            {`Couldn’t move ${moved.skipped.join(', ')}. `}
            {moved.skipped.length === 1
              ? 'It’s still in this browser, and you can log it again.'
              : 'They’re still in this browser, and you can log them again.'}
          </div>
        )}
      </div>
      <button onClick={dismiss}>Got it</button>
    </div>
  )
}

function newestFirst(a: Entry, b: Entry) {
  return (b.date + b.time).localeCompare(a.date + a.time)
}

export function App() {
  const [diary, setDiary] = useState<Snapshot>()
  const [access, setAccess] = useState<'open' | 'signedOut' | 'signingOut' | 'restoreExpired'>('open')
  const [today, setToday] = useState(() => localDate())
  const [now, setNow] = useState(() => new Date())
  const [selected, setSelected] = useState('')
  const [page, setPage] = useState<Page>('Home')
  const [month, setMonth] = useState('') // the one on Har Kow's month page
  const [withBills, setWithBills] = useState(false) // Har Kow leaves regular bills out each time the app is opened
  const [panel, setPanel] = useState<Panel>()
  const [error, setError] = useState('')
  const [offlineError, setOfflineError] = useState(false)
  const [newVersion, setNewVersion] = useState(false)
  const versions = useRef<ReturnType<typeof watchVersions>>(undefined)
  const day = selected || today
  const viewOnly = !!diary?.copySavedAt
  const [saving, setSaving] = useState(false)
  async function holdOpen(write: () => Promise<void>) {
    setSaving(true)
    try {
      await write()
    } finally {
      setSaving(false)
    }
  }
  // A new login gets its own sequence. Neither late reads nor late writes can reopen a session.
  const session = useRef<{ revision: number; move?: Promise<void> } | null>({ revision: 0 })
  const [moved, setMoved] = useState<Added | 'waiting'>()
  const endSession = useCallback((reason: 'signingOut' | 'expired' | 'signedOut' | 'restoreExpired') => {
    session.current = null
    setDiary(undefined)
    setMoved(undefined)
    setError('')
    setSelected('')
    setPage('Home')
    setAccess(reason === 'expired' ? 'signedOut' : reason)
    // Keep just the open draft until the person has seen the warning.
    setPanel(current => reason === 'expired' && current && ['entry', 'feeling', 'expense', 'bill'].some(kind => kind in current) ? current : undefined)
  }, [])

  async function leave() {
    endSession('signingOut')
    try {
      await signOut()
    } catch {
      setError('Couldn’t finish signing out. Please try again.')
    } finally {
      setAccess('signedOut')
    }
  }

  const refresh = useCallback(async () => {
    const active = session.current
    if (!active) return
    const revision = ++active.revision
    // Before the first read, so moved meals show straight away. If it fails, the next refresh tries again.
    active.move ??= moveBrowserDiary().then(
      (added) => {
        if (active !== session.current) return
        const news = added && (added.entries || added.favourites || added.skipped.length)
        setMoved(news ? added : undefined)
      },
      () => {
        active.move = undefined
        if (active === session.current) setMoved('waiting')
      },
    )
    await active.move
    if (active !== session.current || revision !== active.revision) return
    try {
      const result = await readDiary()
      if (active !== session.current || revision !== active.revision) return
      result.entries.sort(newestFirst)
      setDiary(result)
      setError('')
    } catch (reason) {
      if (active !== session.current || revision !== active.revision) return
      if (reason instanceof SignInNeeded) endSession('expired')
      else setError(reason instanceof OfflineError
        ? 'Can’t reach your online diary. Check your connection and try again.'
        : 'Couldn’t load your diary. Please try again.')
    }
  }, [endSession])

  async function restore(file: Diary) {
    const active = session.current
    if (!active || viewOnly) throw new SignInNeeded()
    try {
      return await restoreDiary(file)
    } catch (reason) {
      if (active === session.current && reason instanceof SignInNeeded) endSession('restoreExpired')
      throw reason
    } finally {
      // A lost reply can still mean some meals made it online.
      if (active === session.current) await refresh()
    }
  }

  async function change(
    write: () => Promise<void>,
    saved: (current: Snapshot) => Snapshot,
    done?: () => void,
  ) {
    const active = session.current
    if (!active || viewOnly) return
    try {
      await write()
    } catch (reason) {
      if (active !== session.current) return
      if (reason instanceof SignInNeeded) endSession('expired')
      else throw reason
      return
    }
    if (active !== session.current) return
    // Show the confirmed change even if the next read fails without a device copy.
    setDiary(current => current && saved(current))
    done?.()
    await refresh()
  }

  useEffect(() => {
    const tick = () => {
      setToday(localDate())
      setNow(new Date())
    }
    const update = () => {
      tick()
      void refresh()
    }
    const signedOutElsewhere = (event: StorageEvent) => {
      if (event.key === null || (event.key === SESSION_KEY && event.newValue === null))
        endSession('signedOut')
    }
    const warn = () => setOfflineError(true)
    const timer = setInterval(tick, 30000)
    update()
    window.addEventListener('focus', update)
    window.addEventListener('online', update)
    window.addEventListener('storage', signedOutElsewhere)
    if ('serviceWorker' in navigator)
      versions.current = watchVersions(navigator.serviceWorker, () => setNewVersion(true), warn, () => location.reload())
    else warn()
    // Phones may send only this one when the app is opened again from the Home Screen.
    const seen = () => {
      if (document.visibilityState === 'visible') versions.current?.check()
    }
    document.addEventListener('visibilitychange', seen)
    window.addEventListener('focus', seen)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', update)
      window.removeEventListener('online', update)
      window.removeEventListener('storage', signedOutElsewhere)
      document.removeEventListener('visibilitychange', seen)
      window.removeEventListener('focus', seen)
      versions.current?.stop()
    }
  }, [endSession, refresh])
  // The browser's own bar matches the page: warm on Home, white at the clinic, purple with Bao.
  const money = page === 'Money' || page === 'Month'
  const warm = access === 'open' && (page === 'Home' || money)
  const training = useTraining(access === 'open' && (page === 'Home' || page === 'Today' || page === 'Journal') && !!diary, today, viewOnly)
  const heldTraining = useLastAnswer(training, access === 'open' && !!diary && !viewOnly)
  const barColour = warm ? '#ffebc6' : access === 'open' && page === 'Clinic' ? '#ffffff' : '#f3e5ff'
  useEffect(() => {
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', barColour)
  }, [barColour])
  const versionNote = newVersion && (
    <div className="diary-status" role="status">
      <div>A new version of BellyAbs is ready.</div>
      <button onClick={() => versions.current?.move()}>Update now</button>
    </div>
  )
  if (access === 'signingOut') return <main className="welcome">Signing out…</main>
  if ((access === 'signedOut' || access === 'restoreExpired') && !panel && !error) {
    return (
      <>
        {versionNote && <div className="container">{versionNote}</div>}
        {access === 'restoreExpired' && (
          <div className="container diary-status" role="alert">
            Your login has ended. Sign in again to restore your file.
          </div>
        )}
        <SignIn onSuccess={() => {
          session.current = { revision: 0 }
          setAccess('open')
          void refresh()
        }} />
      </>
    )
  }

  const moveNote = moved && (moved !== 'waiting' || (!viewOnly && !error)) && (
    <MoveNote moved={moved} retry={refresh} dismiss={() => setMoved(undefined)} />
  )
  const status = (
    <>
      {diary?.copySavedAt && (
        <div className="diary-status" role="status">
          <div>
            <div>Can’t reach your online diary. You can look back, and log again once you’re connected.</div>
            <time dateTime={diary.copySavedAt}>
              Saved copy from {new Date(diary.copySavedAt).toLocaleString(undefined, {
                dateStyle: 'medium', timeStyle: 'short',
              })}
            </time>
          </div>
          <button onClick={refresh}>Try again</button>
        </div>
      )}
      {error && (
        <div className="diary-status" role="alert">
          {error}
          <button onClick={access === 'signedOut' ? leave : refresh}>Retry</button>
        </div>
      )}
    </>
  )
  if (!diary && !panel)
    return <main className={warm ? 'welcome hub-opening' : 'welcome'}>{versionNote}{error ? status : 'Opening your diary…'}</main>

  function go(destination: Page, date = '') {
    setPage(destination)
    setSelected(date === today ? '' : date)
    window.scrollTo(0, 0)
  }
  const edit = (entry: Entry) => setPanel({ title: 'Edit entry', entry })
  const editFeeling = (feeling: Feeling) => setPanel({ title: 'Edit entry', feeling })
  // A feeling can't be logged ahead of time.
  const add = (date = page === 'Today' ? day : today, felt?: boolean) =>
    setPanel({ title: 'Add entry', entry: blankEntry(date), feeling: blankFeeling(date < today ? date : today), felt })
  const saveFeeling = (feeling: Feeling, done?: () => void) => change(
    () => holdOpen(() => putFeeling(feeling)),
    current => withFeelings(current, list => [...list.filter(f => f.id !== feeling.id), feeling]),
    done,
  )
  const close = () => setPanel(current => current === panel ? undefined : current)
  const cards = diary?.money?.cards ?? []
  const addExpense = () =>
    setPanel({ title: 'Add expense', expense: { id: newRecord(today).id, name: '', date: today, cents: null, note: '' } })
  const editExpense = (expense: Expense) => setPanel({ title: 'Edit expense', expense })
  /** A row on Har Kow's pages opens where it was logged. */
  function openSpend({ source, id }: Spend) {
    const meal = source === 'meal' && diary?.entries.find((e) => e.id === id)
    const feeling = source === 'feeling' && diary?.feelings?.find((f) => f.id === id)
    const expense = source === 'expense' && diary?.money?.expenses.find((e) => e.id === id)
    if (meal) edit(meal)
    if (feeling) editFeeling(feeling)
    if (expense) editExpense(expense)
  }
  const openMonth = (chosen: string) => {
    setMonth(chosen)
    go('Month')
  }
  const entries = diary?.entries ?? []
  const favourites = diary?.favourites ?? []
  const items = entries.filter((e) => e.date === day)
  const feelings = diary?.feelings ?? []
  const going = ongoing(feelings, today)
  // What is still going has its own rows above today's list, so it isn't in the list as well.
  const felt = feelings.filter((f) => covers(f, day) && !(day === today && going.includes(f)))
  const shortcuts = [
    ...favourites,
    ...quickMeals(day).filter(
      (e) => !favourites.some((f) => f.name.toLowerCase() === e.name.toLowerCase()),
    ),
  ].slice(0, 3)
  const notices = (
    <>
      {offlineError && <div role="alert">Offline access unavailable. Keep this tab open.</div>}
      {!panel && versionNote}
      {!panel && status}
      {!panel && moveNote}
    </>
  )
  const bao = diary && baoNow(diary, day, today, now)
  const lifting = day === today && baoIsLifting(heldTraining, now)
  // Har Kow's two pages. They keep Home's bottom bar.
  const moneyPage = (diary: Diary) => {
    const nav = <Navigation page="Home" go={go} viewOnly={viewOnly} add={() => setPanel({ title: 'What happened?' })} />
    if (page === 'Month')
      return (
        <MonthPage
          diary={diary}
          month={month}
          today={today}
          now={now}
          withBills={withBills}
          setWithBills={setWithBills}
          notices={notices}
          nav={nav}
          back={() => go('Money')}
          openMonth={openMonth}
        />
      )
    return (
      <MoneyPage
        diary={diary}
        today={today}
        now={now}
        withBills={withBills}
        setWithBills={setWithBills}
        notices={notices}
        nav={nav}
        viewOnly={viewOnly}
        ask={() => setPanel({ title: 'Ask Har Kow' })}
        add={addExpense}
        open={openSpend}
        addBill={() => setPanel({
          title: 'Add regular bill',
          bill: { id: newRecord(today).id, name: '', cents: null, day: null, from: null },
        })}
        openBill={(bill) => setPanel({ title: 'Edit regular bill', bill })}
        openMonth={openMonth}
        saveMileValue={(id, value) => change(
          () => putMileValue(id, value),
          current => withMoney(current, ({ rates }) => ({
            ...(rates && { rates: rates.map(r => (r.id === id ? { ...r, mileValue: value } : r)) }),
          })),
        )}
      />
    )
  }
  const content = diary && bao && (page === 'Home' ? (
    <Home
      training={training}
      diary={diary}
      today={today}
      now={now}
      withBills={withBills}
      notices={notices}
      nav={<Navigation page={page} go={go} viewOnly={viewOnly} add={() => setPanel({ title: 'What happened?' })} />}
      goHome={() => go('Home')}
      openFood={() => go('Today')}
      openBody={() => go('Clinic')}
      openMoney={() => go('Money')}
      openWeek={() => setPanel({ title: 'Your week' })}
    />
  ) : money ? (
    moneyPage(diary)
  ) : (
    <>
      <header className="top">
        <div className="container">
          <button className="brand" onClick={() => go('Home')}>
            BellyAbs
            <small className="version">v{version}</small>
          </button>
          <Navigation page={page} go={go} viewOnly={viewOnly} add={() => add()} />
          {page === 'Today' && (
            <DiaryCalendar
              day={day}
              today={today}
              entries={entries}
              birthday={diary.preferences.birthday}
              select={(date) => go('Today', date)}
            />
          )}
        </div>
      </header>
      <div className="container">{notices}</div>
      {/* Outside both pages, so switching keeps the keyboard's place on it. */}
      {(page === 'Today' || page === 'Trends') && (
        <div className="either bao-switch" role="group" aria-label="Bao’s page">
          {(['Today', 'Trends'] as const).map((side) => (
            <button key={side} aria-pressed={page === side} onClick={() => go(side)}>{side}</button>
          ))}
        </div>
      )}
      {page === 'Today' ? (
        <main className="container home">
          <div className="hero">
            <div className="day-title">
              <h1>{day === today ? 'Today' : dateLabel(day, { day: 'numeric', month: 'long' })}</h1>
              {day === today ? (
                <p>
                  {items.length
                    ? items.length + ' ' + (items.length === 1 ? 'entry' : 'entries') + ' logged'
                    : 'Your food diary'}
                </p>
              ) : (
                <button className="inline" onClick={() => go('Today')}>
                  Back to today
                </button>
              )}
            </div>
            <button
              className={lifting ? 'bao lifting' : 'bao'}
              aria-label="Ask Bao"
              onClick={() => setPanel({ title: 'Ask Bao' })}
            >
              <img src={lifting ? '/bao-deadlift.webp' : bao.picture} alt="" />
              <i aria-hidden="true">✦</i>
              <span className="bubble">
                {bao.line}
                <small>
                  <MessageCircle size={14} /> Ask Bao
                </small>
              </span>
            </button>
          </div>
          <div className="columns">
            <Summary items={items} details={() => setPanel({ title: 'Daily details' })} />
            <section className="panel log">
              <div className="section-heading">
                <h2>{day === today ? 'Today’s log' : 'Log'}</h2>
                <button className="inline" disabled={viewOnly} onClick={() => add()}>
                  <Plus size={17} strokeWidth={3} /> Add
                </button>
              </div>
              {!diary.feelings && <p>Your feelings couldn’t be loaded, so only meals are here.</p>}
              {day === today && (
                <Ongoing feelings={going} today={today} viewOnly={viewOnly} save={saveFeeling} edit={editFeeling} />
              )}
              {items.length === 0 && (
                <p>{viewOnly ? 'No meals logged for this day.' : 'Pick a quick add or log your own meal.'}</p>
              )}
              <QuickAdd
                disabled={viewOnly}
                items={shortcuts}
                open={(entry) => setPanel({ title: 'Add entry', entry: repeatEntry(entry, day) })}
              />
              <DayList meals={items} feelings={felt} day={day} today={today} editMeal={edit} editFeeling={editFeeling} />
            </section>
          </div>
        </main>
      ) : (
        <main className="container inner">
          {page === 'Journal' && (
            <Journal
              entries={entries}
              feelings={diary.feelings}
              expenses={diary.money?.expenses}
              cards={cards}
              training={training}
              today={today}
              editMeal={edit}
              editFeeling={editFeeling}
              editExpense={editExpense}
            />
          )}
          {page === 'Trends' && <Trends entries={entries} today={today} visit={(date) => go('Today', date)} />}
          {page === 'Clinic' && (
            <Clinic diary={diary} viewOnly={viewOnly} edit={editFeeling} save={saveFeeling} today={today} now={now}>
              <h1>Clinic</h1>
            </Clinic>
          )}
          {page === 'You' && (
            <Settings
              diary={diary}
              viewOnly={viewOnly}
              signOut={leave}
              restore={restore}
              save={(preferences) => change(
                () => putPreferences(preferences),
                current => ({ ...current, preferences }),
              )}
              remove={(id) => change(
                () => removeFavourite(id),
                current => ({ ...current, favourites: current.favourites.filter(f => f.id !== id) }),
              )}
              saveCard={(card) => change(
                () => putCard(card),
                current => withMoney(current, ({ cards }) => ({ cards: [...cards.filter(c => c.id !== card.id), card] })),
              )}
            />
          )}
        </main>
      )}
    </>
  ))

  const mealForm = panel && 'entry' in panel && (
    <EntryForm
      initial={panel.entry}
      editing={panel.title === 'Edit entry'}
      favourites={favourites}
      cards={cards}
      viewOnly={viewOnly}
      onSignIn={!diary ? close : undefined}
      onSave={(entry, favourite) => change(
        () => holdOpen(() => putEntry(entry, favourite)),
        current => ({
          ...current,
          entries: [...current.entries.filter(e => e.id !== entry.id), entry].sort(newestFirst),
        }),
        () => {
          close()
          if (panel.title === 'Add entry' || page === 'Today') go('Today', entry.date)
        },
      )}
      onDelete={() => change(
        () => holdOpen(() => removeEntry(panel.entry.id)),
        current => ({
          ...current,
          entries: current.entries.filter(e => e.id !== panel.entry.id),
        }),
        close,
      )}
    />
  )
  const draft = panel && 'feeling' in panel ? panel.feeling : undefined
  const feelingForm = panel && draft && (
    <FeelingForm
      initial={draft}
      editing={panel.title === 'Edit entry'}
      today={today}
      cards={cards}
      viewOnly={viewOnly}
      onSignIn={!diary ? close : undefined}
      onSave={(feeling) => saveFeeling(feeling, () => {
        close()
        // Where it can be seen: among what is going on, or on the day it began.
        if (panel.title === 'Add entry') go('Today', feeling.over ? feeling.date : today)
      })}
      onDelete={() => change(
        () => holdOpen(() => removeFeeling(draft.id)),
        current => withFeelings(current, list => list.filter(f => f.id !== draft.id)),
        close,
      )}
    />
  )

  const expenseForm = panel && 'expense' in panel && (
    <ExpenseForm
      initial={panel.expense}
      editing={panel.title === 'Edit expense'}
      cards={cards}
      bills={diary?.money?.bills ?? []}
      viewOnly={viewOnly}
      onSignIn={!diary ? close : undefined}
      onSave={(expense) => change(
        () => holdOpen(() => putExpense(expense)),
        current => withMoney(current, ({ expenses }) => ({ expenses: [...expenses.filter(e => e.id !== expense.id), expense] })),
        close,
      )}
      onDelete={() => change(
        () => holdOpen(() => removeExpense(panel.expense.id)),
        current => withMoney(current, ({ expenses }) => ({ expenses: expenses.filter(e => e.id !== panel.expense.id) })),
        close,
      )}
    />
  )
  const billForm = panel && 'bill' in panel && (
    <BillForm
      initial={panel.bill}
      editing={panel.title === 'Edit regular bill'}
      today={today}
      cards={cards}
      expenses={diary?.money?.expenses ?? []}
      viewOnly={viewOnly}
      onSignIn={!diary ? close : undefined}
      onSave={(bill) => change(
        () => holdOpen(() => putBill(bill, panel.title === 'Edit regular bill')),
        current => withMoney(current, ({ bills }) => ({ bills: [...bills.filter(b => b.id !== bill.id), bill] })),
        close,
      )}
      onDelete={() => change(
        () => holdOpen(() => removeBill(panel.bill.id)),
        current => withMoney(current, ({ bills }) => ({ bills: bills.filter(b => b.id !== panel.bill.id) })),
        close,
      )}
    />
  )

  return (
    <>
      {content}
      {panel && (
        <Sheet panel={panel} close={diary ? close : undefined} saving={saving}>
          {status}
          {mealForm && feelingForm ? (
            <Either meal={mealForm} feeling={feelingForm} busy={saving} start={'felt' in panel ? panel.felt : undefined} />
          ) : mealForm || feelingForm}
          {expenseForm}
          {billForm}
          {panel.title === 'What happened?' && diary && (
            <LogChoices now={now} doctor={doctorPicture(diary, today, now)} ate={() => add(today)} felt={() => add(today, true)} spent={() => {
              setPanel(undefined)
              go('Money')
            }} />
          )}
          {panel.title === 'Your week' && diary && <WeekTotals diary={diary} today={today} training={training} />}
          {panel.title === 'Daily details' && <Details items={items} />}
          {panel.title === 'Ask Bao' && <AskBao entries={entries} day={day} />}
          {panel.title === 'Ask Har Kow' && diary && <AskKow diary={diary} today={today} withBills={withBills} />}
        </Sheet>
      )}
    </>
  )
}
