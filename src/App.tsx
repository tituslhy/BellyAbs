import { useCallback, useEffect, useRef, useState } from 'react'
import {
  BookOpen,
  CalendarDays,
  ChartNoAxesColumn,
  ChevronLeft,
  ChevronRight,
  House,
  MessageCircle,
  Plus,
  UserRound,
  X,
} from 'lucide-react'
import { blankEntry, localDate, repeatEntry, shiftDate, type Diary, type Entry } from './diary'
import { putEntry, readDiary, removeEntry, putPreferences, removeFavourite } from './store'
import { EntryForm } from './EntryForm'
import { Summary, QuickAdd, MealList, Details, dateLabel, quickMeals } from './summary'
import { Journal, Trends, Settings, AskBao, baoMessage } from './Views'

type Page = 'Today' | 'Journal' | 'Trends' | 'You'
type Panel = { title: 'Add entry' | 'Edit entry'; entry: Entry } | { title: 'Ask Bao' | 'Daily details' }
const tabs = [
  ['Today', House],
  ['Trends', ChartNoAxesColumn],
  ['Journal', BookOpen],
  ['You', UserRound],
] as const

function Navigation({ page, go, add }: { page: Page; go: (p: Page) => void; add: () => void }) {
  const links = tabs.map(([label, Icon]) => (
    <button key={label} aria-current={page === label ? 'page' : undefined} onClick={() => go(label)}>
      <Icon size={23} strokeWidth={2.3} />
      {label}
    </button>
  ))
  return (
    <nav aria-label="Main">
      {links.slice(0, 2)}
      <button className="primary add" aria-label="Add entry" onClick={add}>
        <Plus size={26} strokeWidth={3} />
        <span>Log meal</span>
      </button>
      {links.slice(2)}
    </nav>
  )
}

function Sheet({
  panel,
  close,
  children,
}: {
  panel: Panel
  close: () => void
  children: React.ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-labelledby="sheet-title"
      onCancel={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div>
        <header className="sheet-header">
          <h2 id="sheet-title">{panel.title}</h2>
          <button aria-label="Close" onClick={close}>
            <X />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  )
}

export function App() {
  const [diary, setDiary] = useState<Diary>()
  const [today, setToday] = useState(() => localDate())
  const [selected, setSelected] = useState('')
  const [page, setPage] = useState<Page>('Today')
  const [panel, setPanel] = useState<Panel>()
  const [error, setError] = useState('')
  const [offlineError, setOfflineError] = useState(false)
  const day = selected || today
  const version = useRef(0)
  const refresh = useCallback(async () => {
    const revision = ++version.current
    try {
      const result = await readDiary()
      result.entries.sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time))
      if (revision === version.current) {
        setDiary(result)
        setError('')
      }
    } catch {
      if (revision === version.current)
        setError('Couldn’t open this diary. Check browser storage and try again.')
    }
  }, [])
  useEffect(() => {
    const update = () => {
      setToday(localDate())
      void refresh()
    }
    const warn = () => setOfflineError(true)
    const timer = setInterval(() => setToday(localDate()), 30000)
    update()
    window.addEventListener('focus', update)
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker
        .register('/sw.js')
        .then((registration) => {
          const worker = registration.installing
          if (!worker) {
            if (!registration.active && !registration.waiting) warn()
            return
          }
          const check = () => {
            if (worker.state === 'redundant' && !registration.active) warn()
          }
          worker.addEventListener('statechange', check)
          check()
        })
        .catch(warn)
    } else warn()
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', update)
    }
  }, [refresh])
  if (error)
    return (
      <main role="alert">
        {error} <button onClick={refresh}>Retry</button>
      </main>
    )
  if (!diary) return <main>Opening your diary…</main>
  const { entries, favourites, preferences } = diary
  const items = entries.filter((e) => e.date === day)
  const shortcuts = [
    ...favourites,
    ...quickMeals(day).filter(
      (e) => !favourites.some((f) => f.name.toLowerCase() === e.name.toLowerCase()),
    ),
  ].slice(0, 3)
  function go(destination: Page, date = '') {
    setPage(destination)
    setSelected(date === today ? '' : date)
    window.scrollTo(0, 0)
  }
  const edit = (entry: Entry) => setPanel({ title: 'Edit entry', entry })
  const add = (entry: Entry = blankEntry(page === 'Today' ? day : today)) =>
    setPanel({ title: 'Add entry', entry })
  const close = () => setPanel(undefined)
  return (
    <>
      <header className="top">
        <div className="container">
          <button className="brand" onClick={() => go('Today')}>
            BellyAbs
          </button>
          <Navigation page={page} go={go} add={() => add()} />
          {page === 'Today' && (
            <div className="date-control">
              <button aria-label="Previous day" onClick={() => go('Today', shiftDate(day, -1))}>
                <ChevronLeft size={17} />
              </button>
              <label>
                <CalendarDays size={18} />
                {dateLabel(day)}
                <input
                  aria-label="Select day"
                  type="date"
                  value={day}
                  onChange={(e) => go('Today', e.target.value)}
                />
              </label>
              <button aria-label="Next day" onClick={() => go('Today', shiftDate(day, 1))}>
                <ChevronRight size={17} />
              </button>
            </div>
          )}
        </div>
      </header>
      {offlineError && <div role="alert">Offline access unavailable. Keep this tab open.</div>}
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
            <button className="bao" aria-label="Ask Bao" onClick={() => setPanel({ title: 'Ask Bao' })}>
              <img src="/bao.webp" alt="" />
              <i aria-hidden="true">✦</i>
              <span className="bubble">
                {baoMessage(items, preferences, day)}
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
                <h2>{day === today ? 'Today’s meals' : 'Meals'}</h2>
                <button className="inline" onClick={() => add()}>
                  <Plus size={17} strokeWidth={3} /> Add
                </button>
              </div>
              {items.length === 0 && <p>Pick a quick add or log your own meal.</p>}
              <QuickAdd items={shortcuts} open={(entry) => add(repeatEntry(entry, day))} />
              <MealList items={items} edit={edit} />
            </section>
          </div>
        </main>
      ) : (
        <main className="container inner">
          {page === 'Journal' && <Journal entries={entries} edit={edit} />}
          {page === 'Trends' && (
            <Trends entries={entries} today={today} visit={(date) => go('Today', date)} />
          )}
          {page === 'You' && (
            <Settings
              diary={diary}
              save={async (p) => {
                await putPreferences(p)
                await refresh()
              }}
              remove={async (id) => {
                await removeFavourite(id)
                await refresh()
              }}
            />
          )}
        </main>
      )}
      {panel && (
        <Sheet panel={panel} close={close}>
          {'entry' in panel && (
            <EntryForm
              initial={panel.entry}
              editing={panel.title === 'Edit entry'}
              favourites={favourites}
              onSave={async (entry, favourite) => {
                await putEntry(entry, favourite)
                await refresh()
                close()
                if (panel.title === 'Add entry' || page === 'Today') go('Today', entry.date)
              }}
              onDelete={async () => {
                await removeEntry(panel.entry.id)
                await refresh()
                close()
              }}
            />
          )}
          {panel.title === 'Daily details' && <Details items={items} />}
          {panel.title === 'Ask Bao' && <AskBao entries={entries} day={day} />}
        </Sheet>
      )}
    </>
  )
}
