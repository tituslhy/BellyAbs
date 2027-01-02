// Har Kow's two pages: the books as they stand, and one month's picture. Food and medical bills are worked out
// from the diary each time, so there is nothing to keep in step.
import { useId, useState, type ReactNode } from 'react'
import {
  BookOpen, CalendarCheck, CalendarDays, ChartColumn, ChevronLeft, ChevronRight, MessageCircle, MoveDown, MoveUp,
  Pencil, Plus, Repeat, Wallet,
} from 'lucide-react'
import { kowQuestions } from './ask-kow'
import { icons } from './category-icons'
import type { Diary } from './diary'
import { kowLine, kowPicture, monthLine, monthName } from './kow'
import {
  biggest, billsIn, categories, dollars, lastWeek, monthEnd, monthOf, monthPicture, monthsWithSpending, monthStart, origin,
  paidLabel, share, spends, tally, withoutBills, type Bill, type Card, type CategoryId, type MonthPicture, type Spend,
} from './money'
import { CardRewards, WhichCard } from './RewardsView'
import { useShake } from './shake'
import { dateLabel } from './summary'
import './money.css'

const tags = {
  diary: [BookOpen, 'From diary'],
  claude: [MessageCircle, 'Told Claude'],
  bill: [Repeat, 'Regular bill'],
} as const

function Tag({ from }: { from: keyof typeof tags }) {
  const [Icon, label] = tags[from]
  return (
    <span className={'kow-tag ' + from}>
      <Icon size={13} /> {label}
    </span>
  )
}

function Tile({ category }: { category: CategoryId }) {
  const Icon = icons[category]
  return (
    <span className="kow-tile" aria-hidden="true">
      <Icon size={21} />
    </span>
  )
}

const dayMonth = (day: string) => dateLabel(day, { day: 'numeric', month: 'short' })
function range(from: string, to: string) {
  if (from === to) return dayMonth(from)
  if (monthOf(from) === monthOf(to)) return `${Number(from.slice(8))}–${dayMonth(to)}`
  return `${dayMonth(from)} – ${dayMonth(to)}`
}

function Row({ spend, cards, today, tag, open }: {
  spend: Spend
  cards: Card[]
  today: string
  tag?: boolean
  open: (spend: Spend) => void
}) {
  const from = origin(spend)
  const day = monthOf(spend.date) === monthOf(today)
    ? dateLabel(spend.date, { weekday: 'short', day: 'numeric' })
    : dateLabel(spend.date, { day: 'numeric', month: 'short', ...(spend.date.slice(0, 4) !== today.slice(0, 4) && { year: 'numeric' }) })
  return (
    <li>
      <button className="kow-row" onClick={() => open(spend)}>
        <Tile category={spend.category} />
        <span className="kow-what">
          <strong>{spend.name}</strong>
          <small>
            <b>{day}</b> · {categories[spend.category]}
            {spend.method && ' · ' + paidLabel(spend.method, cards)}
          </small>
        </span>
        <span className="kow-amount">
          <strong>{dollars(spend.cents)}</strong>
          {from && (tag || from === 'diary') && <Tag from={from} />}
        </span>
      </button>
    </li>
  )
}

/** Where he can be asked things, the whole row is the button. */
function Says({ line, now, ask }: Readonly<{ line: string; now: Date; ask?: () => void }>) {
  const { className, shake, settle } = useShake()
  const id = useId()
  const row = (
    <>
      <img src={kowPicture(now)} alt="" className={className} onAnimationEnd={settle} />
      <span className="kow-words">
        <strong>Har Kow, CPA</strong>
        <span className="kow-line" id={id}>{line}</span>
        {ask && (
          <small>
            <MessageCircle size={14} /> Ask Har Kow
          </small>
        )}
      </span>
    </>
  )
  if (!ask) return <section className="kow-says">{row}</section>
  return (
    <button
      type="button"
      className="kow-says"
      aria-label="Ask Har Kow"
      aria-describedby={id}
      onClick={() => {
        shake()
        ask()
      }}
    >
      {row}
    </button>
  )
}

export function AskKow({ diary, today, withBills }: Readonly<{ diary: Diary; today: string; withBills: boolean }>) {
  const [picked, setPicked] = useState<number>()
  const questions = kowQuestions(diary, today, withBills)
  const answer = picked === undefined ? undefined : questions[picked].answer
  return (
    <div className="ask ask-kow">
      <p>{monthName(monthOf(today), { month: 'long', year: 'numeric' })} so far</p>
      {questions.map(({ question }, i) => (
        <button key={question} aria-pressed={picked === i} onClick={() => setPicked(i)}>
          {question}
          <ChevronRight size={17} />
        </button>
      ))}
      <div className="kow-answer" aria-live="polite">
        {answer && (
          <>
            <p>{answer.lead}</p>
            {answer.lists.map(({ title, total, rows }) => (
              <section key={title ?? ''}>
                {title && (
                  <h3>
                    <span>{title}</span>
                    <span>{total}</span>
                  </h3>
                )}
                <ul>
                  {rows.map((row) => (
                    <li key={row.name + row.amount}>
                      <span>{row.name}</span>
                      <b>{row.amount}</b>
                      {row.more && <small>{row.more}</small>}
                    </li>
                  ))}
                </ul>
              </section>
            ))}
            {answer.notes.map((note) => <small key={note}>{note}</small>)}
          </>
        )}
      </div>
    </div>
  )
}

/** Says whether the sums above have the regular bills in them, and changes it. */
function BillSwitch({ on, set }: Readonly<{ on: boolean; set: (on: boolean) => void }>) {
  return (
    <label className="kow-switch">
      <Repeat size={16} aria-hidden="true" />
      <span>Include regular bills</span>
      <input type="checkbox" role="switch" checked={on} onChange={(event) => set(event.target.checked)} />
    </label>
  )
}

const FromDiary = () => (
  <p className="kow-note">
    <BookOpen size={18} />
    Food comes from your diary and medical bills from Dr. Siew Mai’s notes. No need to log either twice.
  </p>
)

/** What the sums leave out, so a total never looks more complete than it is. */
function Gaps({ unpriced, medical }: { unpriced: number; medical: boolean }) {
  return (
    <>
      {unpriced > 0 && (
        <p className="kow-gap">{unpriced === 1 ? '1 meal has' : unpriced + ' meals have'} no price, so this is the least it can be.</p>
      )}
      {medical && <p className="kow-gap">Medical bills couldn’t be loaded, so they aren’t counted.</p>}
    </>
  )
}

const Unavailable = () => (
  <section className="kow-card">
    <h2>Money isn’t available</h2>
    <p>Your money records couldn’t be loaded, so there are no totals to show. Your diary is fine. Try again in a while.</p>
  </section>
)

/** This month's total, over what of it came from the diary. */
function SoFar({ diary, counted, today, children }: Readonly<{ diary: Diary; counted: Diary; today: string; children: ReactNode }>) {
  const start = monthStart(monthOf(today))
  const { from, total, unpriced, byCategory: { food, medical } } = tally(counted, start, today)
  // With nothing else in the month, say that bills were left out, not that nothing was spent.
  const none = counted !== diary && billsIn(diary, start, today) ? 'Only bills so far' : 'Nothing yet'
  return (
    <section className="kow-total" aria-label="This month so far">
      <span className="kow-tile" aria-hidden="true">
        <Wallet size={28} />
      </span>
      <h2>This month so far</h2>
      <span className="kow-when">{range(from, today)}</span>
      <strong>{total ? dollars(total) : none}</strong>
      <p>
        {food || medical ? (
          <>
            From your diary · Food <b>{dollars(food)}</b>
            {medical > 0 && <> · Medical <b>{dollars(medical)}</b></>}
          </>
        ) : (
          'Nothing with a price in your diary this month'
        )}
      </p>
      <Gaps unpriced={unpriced} medical={!diary.feelings} />
      {children}
    </section>
  )
}

export function MoneyPage({
  diary, today, now, withBills, setWithBills, notices, nav, viewOnly, ask, add, open, addBill, openBill, openMonth, saveMileValue,
}: Readonly<{
  diary: Diary
  today: string
  now: Date
  withBills: boolean
  setWithBills: (on: boolean) => void
  notices: ReactNode
  nav: ReactNode
  viewOnly: boolean
  ask: () => void
  add: () => void
  open: (spend: Spend) => void
  addBill: () => void
  openBill: (bill: Bill) => void
  openMonth: (month: string) => void
  saveMileValue: (cardId: string, value: number) => Promise<void>
}>) {
  const [shown, setShown] = useState(5)
  const month = monthOf(today)
  // What is added up. The list of entries, the card rewards and the bills themselves always have everything.
  const counted = withBills ? diary : withoutBills(diary)
  const week = lastWeek(counted, today)
  const billsThisMonth = billsIn(diary, monthStart(month), today)
  const billsLastWeek = billsIn(diary, week.from, week.to)
  const quietWeek = billsLastWeek && !withBills ? 'Only regular bills last week.' : 'Nothing with a price for last week.'
  const { top, rest } = biggest(week)
  const all = spends(diary)
  const finished = monthsWithSpending(diary, today).filter((m) => m < month).at(-1)
  const bills = diary.money?.bills ?? []
  const cards = diary.money?.cards ?? []
  return (
    <div className="hub kow">
      <main>
        <header>
          <h1>Money</h1>
          <time dateTime={today}>
            <CalendarDays size={17} /> {dateLabel(today, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}
          </time>
        </header>
        {notices}
        <Says now={now} line={kowLine(diary, today, withBills)} ask={ask} />
        {!diary.money ? (
          <Unavailable />
        ) : (
          <>
            <SoFar diary={diary} counted={counted} today={today}>
              {(billsThisMonth || billsLastWeek) && <BillSwitch on={withBills} set={setWithBills} />}
            </SoFar>

            <section className="kow-card">
              <div className="kow-heading small">
                <span>
                  <CalendarCheck size={18} /> Monday check-in
                </span>
                <span>{range(week.from, week.to)}</span>
              </div>
              <div className="kow-heading">
                <h2>Last week’s biggest</h2>
                {top.length > 0 && <span>Top {top.length}</span>}
              </div>
              {top.length === 0 ? (
                <>
                  <p>{quietWeek}</p>
                  <Gaps unpriced={week.unpriced} medical={!diary.feelings} />
                </>
              ) : (
                <>
                  <ul>
                    {top.map((spend) => <Row key={spend.source + spend.id} spend={spend} cards={cards} today={today} open={open} />)}
                  </ul>
                  <dl>
                    <div>
                      <dt>Rest of the week</dt>
                      <dd>{dollars(rest)}</dd>
                    </div>
                    <div className="kow-sum">
                      <dt>Week total</dt>
                      <dd>{dollars(week.total)}</dd>
                    </div>
                  </dl>
                  <Gaps unpriced={week.unpriced} medical={!diary.feelings} />
                </>
              )}
            </section>

            <CardRewards diary={diary} month={month} today={today} viewOnly={viewOnly} saveMileValue={saveMileValue} />
            <WhichCard diary={diary} today={today} />

            <section className="kow-card">
              <h2>Recent entries</h2>
              {all.length === 0 && <p>Nothing here yet. Tell Claude what you spent, or add one by hand.</p>}
              <ul>
                {all.slice(0, shown).map((spend) => <Row key={spend.source + spend.id} spend={spend} cards={cards} today={today} tag open={open} />)}
              </ul>
              {all.length > shown && (
                <button className="kow-more" onClick={() => setShown(shown + 20)}>Show more</button>
              )}
              <FromDiary />
            </section>
            <p className="kow-add">
              Just tell Claude. Or{' '}
              <button disabled={viewOnly} onClick={add}>
                add one by hand <Pencil size={16} />
              </button>
            </p>

            <section className="kow-card">
              <h2>Regular bills</h2>
              {bills.length === 0 && <p>Rent, phone, subscriptions. Set one up once and it adds itself each month.</p>}
              <ul>
                {bills.map((bill) => (
                  <li key={bill.id}>
                    <button className="kow-row" onClick={() => openBill(bill)}>
                      <Tile category={bill.category} />
                      <span className="kow-what">
                        <strong>{bill.name}</strong>
                        <small>
                          <b>Day {bill.day}</b> · {categories[bill.category]}
                          {bill.method && ' · ' + paidLabel(bill.method, cards)}
                        </small>
                      </span>
                      <span className="kow-amount">
                        <strong>{dollars(bill.cents)}</strong>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              <button className="kow-more" disabled={viewOnly} onClick={addBill}>
                <Plus size={17} strokeWidth={3} /> Add a regular bill
              </button>
            </section>

            <button className="kow-month" onClick={() => openMonth(finished ?? month)}>
              <span className="kow-tile" aria-hidden="true">
                <ChartColumn size={26} />
              </span>
              <span>
                <strong>{monthName(finished ?? month, { month: 'long', year: 'numeric' })}</strong>
                <small>{finished ? 'See the month-end picture' : 'See the picture so far'}</small>
              </span>
              <ChevronRight size={20} />
            </button>
          </>
        )}
      </main>
      {nav}
    </div>
  )
}

/** The month's total beside the one before, only when that is fair. */
function Compared({ picture: { before, total, finished } }: { picture: MonthPicture }) {
  if (!before) {
    return <p>{finished ? 'No fully tracked month before it to compare with' : 'The month isn’t over, so no comparison yet'}</p>
  }
  const name = monthName(monthOf(before.from))
  const difference = total - before.total
  if (difference === 0) return <p>The same as {name}’s <b>{dollars(before.total)}</b></p>
  return (
    <p>
      <b>{dollars(Math.abs(difference))} {difference < 0 ? 'less' : 'more'}</b> than {name}’s <b>{dollars(before.total)}</b>
    </p>
  )
}

/** The earlier month can be a minimum too. */
function EarlierGap({ before }: { before: MonthPicture['before'] }) {
  if (!before?.unpriced) return null
  const meals = before.unpriced === 1 ? 'a meal' : before.unpriced + ' meals'
  return (
    <p className="kow-gap">
      {monthName(monthOf(before.from))} has {meals} with no price too, so it was at least that.
    </p>
  )
}

function Moved({ cents, was }: { cents: number; was: number }) {
  if (cents === was) return 'same'
  if (cents > was) return <><MoveUp size={14} /> up {dollars(cents - was)}</>
  return <><MoveDown size={14} /> down {dollars(was - cents)}</>
}

function Change({ month, cents, was }: { month: string; cents: number; was: number }) {
  return (
    <div className="kow-change">
      <span>{monthName(month, { month: 'short' })} {dollars(was)}</span>
      <b>
        <Moved cents={cents} was={was} />
      </b>
    </div>
  )
}

function HowPaid({ picture: { byMethod, total }, cards }: { picture: MonthPicture; cards: Card[] }) {
  if (!byMethod.length) return null
  return (
    <section className="kow-card">
      <h2>How you paid</h2>
      <ul className="kow-methods">
        {byMethod.map(({ method, cents }) => (
          <li key={method ?? ''}>
            <span>{method ? paidLabel(method, cards) : 'Not noted'}</span>
            <b>{share(cents, total)}</b>
            <strong>{dollars(cents)}</strong>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** To the months either side that have something in them. */
function MonthSteps({ diary, month, today, openMonth }: {
  diary: Diary
  month: string
  today: string
  openMonth: (month: string) => void
}) {
  const months = [...new Set([...monthsWithSpending(diary, today), monthOf(today)])].sort((a, b) => a.localeCompare(b))
  const earlier = months.filter((m) => m < month).at(-1)
  const later = months.find((m) => m > month)
  if (!earlier && !later) return null
  return (
    <div className="kow-months">
      {earlier ? (
        <button onClick={() => openMonth(earlier)}>
          <ChevronLeft size={17} /> {monthName(earlier, { month: 'short', year: 'numeric' })}
        </button>
      ) : <span />}
      {later && (
        <button onClick={() => openMonth(later)}>
          {monthName(later, { month: 'short', year: 'numeric' })} <ChevronRight size={17} />
        </button>
      )}
    </div>
  )
}

export function MonthPage({ diary, month, today, now, withBills, setWithBills, notices, nav, back, openMonth }: Readonly<{
  diary: Diary
  month: string
  today: string
  now: Date
  withBills: boolean
  setWithBills: (on: boolean) => void
  notices: ReactNode
  nav: ReactNode
  back: () => void
  openMonth: (month: string) => void
}>) {
  const picture = monthPicture(withBills ? diary : withoutBills(diary), month, today)
  const { before, total } = picture
  const end = monthEnd(month)
  const billsThisMonth = billsIn(diary, monthStart(month), end < today ? end : today)
  const billsCompared = !!before && billsIn(diary, before.from, before.to)
  const none = billsThisMonth && !withBills ? 'Only regular bills' : 'Nothing recorded'
  const rows = (Object.keys(categories) as CategoryId[])
    .map((id) => ({ id, cents: picture.byCategory[id], was: before?.byCategory[id] ?? 0 }))
    .filter((row) => row.cents || row.was)
    .sort((a, b) => b.cents - a.cents)
  return (
    <div className="hub kow">
      <main>
        <header>
          <button className="kow-back" onClick={back}>
            <ChevronLeft size={18} /> Har Kow
          </button>
          <h1>{monthName(month, { month: 'long', year: 'numeric' })}</h1>
        </header>
        {notices}
        <Says now={now} line={monthLine(picture, diary, today)} />
        {!diary.money ? (
          <Unavailable />
        ) : (
          <>
            <section className="kow-total" aria-label="Total spent">
              <span className="kow-tile" aria-hidden="true">
                <Wallet size={28} />
              </span>
              <h2>{picture.finished ? 'Total spent' : 'Spent so far'}</h2>
              <strong>{total ? dollars(total) : none}</strong>
              <Compared picture={picture} />
              <Gaps unpriced={picture.unpriced} medical={!diary.feelings} />
              <EarlierGap before={before} />
              {(billsThisMonth || billsCompared) && <BillSwitch on={withBills} set={setWithBills} />}
            </section>

            {rows.length > 0 && (
              <section className="kow-card">
                <h2>Where the money went</h2>
                {before && <p className="kow-versus">vs {monthName(monthOf(before.from), { month: 'long', year: 'numeric' })}</p>}
                <ul>
                  {rows.map(({ id, cents, was }) => (
                    <li className="kow-category" key={id}>
                      <div>
                        <Tile category={id} />
                        <span className="kow-name">
                          <strong>{categories[id]}</strong>
                          {(id === 'food' || id === 'medical') && <Tag from="diary" />}
                        </span>
                        <span className="kow-figure">{dollars(cents)}</span>
                      </div>
                      <div>
                        <span className="kow-bar" aria-hidden="true">
                          <i style={{ width: total ? Math.max(cents ? 2 : 0, (100 * cents) / total) + '%' : 0 }} />
                        </span>
                        <b>{share(cents, total)}</b>
                      </div>
                      {before && <Change month={monthOf(before.from)} cents={cents} was={was} />}
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <HowPaid picture={picture} cards={diary.money.cards} />
            <CardRewards diary={diary} month={month} today={today} />
            <MonthSteps diary={diary} month={month} today={today} openMonth={openMonth} />
            <FromDiary />
          </>
        )}
      </main>
      {nav}
    </div>
  )
}
