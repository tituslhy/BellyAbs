// The page the app opens on: four friends, four doors and one shared week.
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { ArrowUpRight, CalendarDays, ChevronRight, Dumbbell, Expand, Hand, HeartPulse, Soup, Wallet } from 'lucide-react'
import { version } from '../package.json'
import { baoPicture, dressedAt } from './bao'
import { doctorMessage, doctorPicture } from './clinic'
import type { Diary } from './diary'
import { festivalOn, type Scene } from './festivals'
import { baoNow } from './friends'
import { kowLine, kowPicture } from './kow'
import { billsIn, dollars as sgd, monthOf, monthStart, tally, withoutBills } from './money'
import { bodyNow, foodToday, sickLine, week, type Body } from './home'
import {
  coachPicture, coachSays, keepTurn, mostWorked, readTurns, singaporeDay, trainingStatus, type TrainingState,
} from './training'
import { TrainingGrid } from './TrainingGrid'
import { dateLabel, displayTime, money, totalText } from './summary'

type Week = ReturnType<typeof week>
type Day = Week['days'][number]

/** A day with nothing logged has no number, and an unknown amount is never shown as zero. */
function amount(day: Day, value: number | null, missing: number, text: (value: number) => string, empty = '') {
  if (!day.logged) return empty
  return value === null ? '?' : text(value) + (missing ? '*' : '')
}
const short = (value: number) => (value >= 1000 ? (value / 1000).toFixed(1) + 'k' : String(Math.round(value)))
const dollars = (cents: number) => (cents > 0 && cents < 50 ? '<$1' : '$' + short(cents / 100))
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

// They turn in when Bao gets into his pyjamas, and wake when he does.
const bedtime = [[5, 'up'], [22, 'asleep']] as const

// They lie in another order than they stand: the doctor, Bao with two baby buns, Har Kow, then the Coach.
const sleeping: Scene = {
  picture: 'dumplings-asleep',
  alt: 'Everyone asleep in the steamer under a quilt',
  places: [[25, 24, 36, 76, 47], [0, 24, 25, 76, 15], [61, 24, 19, 76, 71], [80, 24, 20, 76, 90]],
}

function Friends({ diary, today, now, training, withBills }: Readonly<CoachProps & { now: Date; withBills: boolean }>) {
  const [speaker, setSpeaker] = useState(0)
  const [hopping, setHopping] = useState<number>()
  const bao = baoNow(diary, today, today, now)
  // The Coach keeps Singapore's date, like Dad Band and Claude's line for him.
  const day = singaporeDay(now)
  const coach = coachSays(diary, day, training, readTurns())
  // A turn is taken only once the line has been on screen.
  const heard = speaker === 3 ? coach.turn : undefined
  const group = heard?.group
  const at = heard?.at
  useEffect(() => {
    if (group !== undefined && at !== undefined) keepTurn(day, { group, at })
  }, [day, group, at])
  const friends = [
    { name: 'Bao', ...bao },
    { name: 'Dr. Siew Mai', picture: doctorPicture(diary, today, now), line: doctorMessage(diary, today) ?? 'I’m here if you need me.' },
    { name: 'Har Kow, CPA', picture: kowPicture(now), line: kowLine(diary, today, withBills) },
    { name: 'Coach Cheong Fun', picture: coachPicture(today, training), line: coach.line },
  ]
  // The poorly picture already has the doctor in it, so it takes both places and she isn't drawn twice.
  const together = bao.picture === '/bao-unwell.webp'
  const tap = (i: number) => ({
    type: 'button' as const,
    'aria-pressed': speaker === i,
    'aria-label': 'Hear from ' + friends[i].name,
    onClick: () => {
      setSpeaker(i)
      setHopping(i)
    },
  })
  // A festival has its own picture from waking until bedtime.
  const scene = dressedAt(bedtime, now) === 'asleep' ? sleeping : festivalOn(now)
  const alone = (i: number, extra = '') => (
    <button
      key={friends[i].name}
      {...tap(i)}
      className={'hub-friend' + extra + (hopping === i ? ' hop' : '')}
      onAnimationEnd={() => setHopping(undefined)}
    >
      <img src={friends[i].picture} alt="" />
    </button>
  )
  return (
    <section aria-label="Your dim sum friends">
      <div
        className="hub-speech"
        aria-live="polite"
        aria-atomic="true"
        style={{ '--tip': (scene?.places[speaker][4] ?? ((speaker + 0.5) * 100) / friends.length) + '%' } as CSSProperties}
      >
        <div className="hub-byline">
          <strong>{friends[speaker].name}</strong>
          <span aria-hidden="true">
            <Hand size={15} /> Tap a friend
          </span>
        </div>
        <p>{friends[speaker].line}</p>
      </div>
      {scene ? (
        <div className="hub-scene">
          <img src={`/${scene.picture}.webp`} alt={scene.alt} />
          {/* Left to right, so the keyboard moves the way the eye does. */}
          {scene.places
            .map(([left, top, width, height], i) => ({ i, left, top, width, height }))
            .sort((a, b) => a.left - b.left)
            .map(({ i, left, top, width, height }) => (
              <button key={friends[i].name} {...tap(i)} style={{ left: left + '%', top: top + '%', width: width + '%', height: height + '%' }} />
            ))}
        </div>
      ) : (
        <div className="hub-cast">
          {together ? (
            <div
              className={hopping === 0 || hopping === 1 ? 'hub-pair hop' : 'hub-pair'}
              onAnimationEnd={() => setHopping(undefined)}
            >
              <img src={bao.picture} alt="" />
              <button {...tap(0)} />
              <button {...tap(1)} />
            </div>
          ) : (
            [alone(0), alone(1)]
          )}
          {alone(2, ' kow')}
          {alone(3, ' coach')}
          <Steamer />
        </div>
      )}
    </section>
  )
}

function Steamer() {
  return (
    <svg className="hub-basket" viewBox="0 0 400 76" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id="hub-bamboo">
          <stop stopColor="#b86721" />
          <stop offset=".11" stopColor="#e49a43" />
          <stop offset=".35" stopColor="#f9bc69" />
          <stop offset=".7" stopColor="#f4ae58" />
          <stop offset=".94" stopColor="#d58836" />
          <stop offset="1" stopColor="#aa5416" />
        </linearGradient>
        <linearGradient id="hub-rim" x2="0" y2="1">
          <stop stopColor="#ffedb0" />
          <stop offset=".3" stopColor="#ffd98b" />
          <stop offset=".72" stopColor="#f8b452" />
          <stop offset="1" stopColor="#dd8532" />
        </linearGradient>
      </defs>
      <path d="M4 12h392l-9 54q-1 8-10 8H23q-9 0-10-8Z" fill="url(#hub-bamboo)" />
      <path d="M10 48h380l-3 18q-1 8-10 8H23q-9 0-10-8Z" fill="#9b470f" opacity=".25" />
      <path
        d={Array.from({ length: 18 }, (_, i) => `M${26 + i * 20.5} 20v27`).join('')}
        stroke="#8f430c"
        strokeOpacity=".24"
        strokeWidth="2.5"
      />
      <rect y="2" width="400" height="17" rx="8" fill="url(#hub-rim)" />
      <rect x="4" y="44" width="392" height="9" rx="4" fill="url(#hub-rim)" />
      <path d="M60 2v17M200 2v17M340 2v17" stroke="#a96f2b" strokeWidth="5" />
    </svg>
  )
}

function bodyCard(body: Body): { metric?: ReactNode; detail: string } {
  if (body.state === 'unreadable') return { detail: 'Your feelings couldn’t be loaded' }
  if (body.state === 'none') return { detail: 'Nothing to report' }
  if (body.state === 'quiet') return { detail: `No news on the ${body.name} since ${body.since}` }
  if (body.state === 'going')
    return {
      metric: (
        <>
          <small>day</small> {body.day}
        </>
      ),
      detail: body.name + (body.others ? `, and ${body.others} more` : ''),
    }
  return {
    metric: (
      <>
        {body.days} <small>{body.days === 1 ? 'day clear' : 'days clear'}</small>
      </>
    ),
    detail: `Last ${body.name} ${body.when}`,
  }
}

/** This month, as Har Kow's page adds it up. Records that couldn't be read are never shown as nothing. */
function moneyCard(diary: Diary, today: string, withBills: boolean): { metric?: ReactNode; detail: string } {
  if (!diary.money) return { detail: 'Your money records couldn’t be loaded' }
  const start = monthStart(monthOf(today))
  const { total, unpriced, byCategory: { food, medical } } = tally(withBills ? diary : withoutBills(diary), start, today)
  const leftOut = !withBills && billsIn(diary, start, today)
  // A meal with no price, or bills that couldn't be read, make the total a minimum.
  const least = unpriced > 0 || !diary.feelings
  if (!total) {
    if (leftOut) return { detail: 'Only regular bills so far this month' }
    return { detail: least ? 'Nothing with a price this month yet' : 'Nothing recorded this month yet' }
  }
  return {
    metric: (
      <>
        {least && <small>at least </small>}
        {sgd(total)} <small>this month</small>
      </>
    ),
    detail: `Food ${sgd(food)}` + (medical ? ` · Medical ${sgd(medical)}` : '') + (diary.feelings ? '' : ' · Medical not loaded') + (leftOut ? ' · Without regular bills' : ''),
  }
}

function Door({ tone, icon, title, metric, detail, open }: {
  tone: 'food' | 'body' | 'money'
  icon: ReactNode
  title: string
  metric?: ReactNode
  detail: string
  open: () => void
}) {
  return (
    <button className={`hub-door ${tone}`} onClick={open}>
      <span className="hub-tile">{icon}</span>
      <span className="hub-door-text">
        <span className="hub-door-top">
          <span className="hub-door-title">{title}</span>
          {metric && <span className="hub-metric">{metric}</span>}
        </span>
        <span className="hub-detail">{detail}</span>
      </span>
      <ChevronRight size={18} />
    </button>
  )
}

type CoachProps = { diary: Diary; today: string; training: TrainingState }

function trainingCard(training: TrainingState): { metric?: ReactNode; detail: string } {
  if (typeof training === 'string') return { detail: trainingStatus[training] }
  const { days } = training
  if (days === null) return { detail: 'No workouts in Dad Band yet' }
  return {
    metric: days === 0 ? 'Today' : <>{days} <small>{days === 1 ? 'day ago' : 'days ago'}</small></>,
    detail: 'Last workout, in Dad Band',
  }
}

/** Looks like the other doors, but leads out to Dad Band. */
function TrainingDoor({ training }: Readonly<{ training: TrainingState }>) {
  const { metric, detail } = trainingCard(training)
  return (
    <a className="hub-door training" href="https://dad-band.vercel.app/" target="_blank" rel="noopener noreferrer">
      <span className="hub-tile"><Dumbbell size={26} /></span>
      <span className="hub-door-text">
        <span className="hub-door-top">
          <span className="hub-door-title">Training</span>
          {metric && <span className="hub-metric">{metric}</span>}
        </span>
        <span className="hub-detail" aria-live="polite">{detail}</span>
      </span>
      <ArrowUpRight size={18} />
    </a>
  )
}

const sessions = (training: Exclude<TrainingState, string>, date: string) =>
  training.workouts.filter(w => w.date === date).length

// Dad Band dates workouts in its own time zone. When its today isn't ours, a count by day could miss one.
const byDay = (training: TrainingState, today: string) =>
  typeof training === 'string' || training.today !== today ? null : training
const otherDate = 'Dad Band is on another date'
const trainingShort = { loading: 'Checking…', offline: 'Offline', setup: 'Dad Band isn’t connected', error: 'Couldn’t load workouts' }

/** The week’s workouts in a few words, for the chart’s spoken summary. */
function weekTraining(training: TrainingState, today: string, days: Week['days']) {
  if (typeof training === 'string') return trainingShort[training]
  if (training.today !== today) return otherDate
  return plural(days.reduce((sum, d) => sum + sessions(training, d.date), 0), 'workout', 'workouts')
}

/** “Most: legs, back”, or how even it was when more than two came level. Nothing if no body part was trained. */
function worked(training: Exclude<TrainingState, string>, days: Week['days']) {
  const most = mostWorked(training.workouts.filter((w) => days.some((d) => d.date === w.date)))
  if (!most) return ''
  if (most.areas.length <= 2) return 'Most: ' + most.areas.join(', ')
  return `${most.areas.length} areas, ${plural(most.days, 'day', 'days')} each`
}

function TrainingRow({ days, today, training }: Readonly<{ days: Week['days']; today: string; training: TrainingState }>) {
  const dated = byDay(training, today)
  const words = weekTraining(training, today, days)
  const key = (
    <span className="hub-key training">
      Training
      {dated && <small>{worked(dated, days) || words}</small>}
    </span>
  )
  if (!dated) {
    return (
      <>
        {key}
        <span className="hub-unread">{words}</span>
        <span className="hub-unread today" />
      </>
    )
  }
  return (
    <>
      {key}
      {days.map((d) => {
        const count = sessions(dated, d.date)
        return (
          <span key={d.date} className={'hub-dot training' + (d.date === today ? ' today' : '')}>
            {count ? <b>{count}</b> : null}
          </span>
        )
      })}
    </>
  )
}

/** What the daily table can and can’t say about training. */
function trainingNote(training: TrainingState, today: string) {
  if (typeof training === 'string') return trainingStatus[training]
  if (training.today !== today) return otherDate + ', so training isn’t counted by day.'
  return 'Training counts workouts recorded in Dad Band.'
}

function Chart({ data, today, training }: Readonly<{ data: Week; today: string; training: TrainingState }>) {
  const { days, average, averageMissing, spent, aches, unsettled } = data
  const peak = (values: (number | null)[]) => Math.max(1, ...values.map((v) => v ?? 0))
  const kcalPeak = peak(days.map((d) => d.kcal))
  const centsPeak = peak(days.map((d) => d.cents))
  const eaten = average === null ? '' : (Math.round(average / 10) * 10).toLocaleString('en-SG')
  const mark = averageMissing ? '*' : ''
  const column = (date: string) => (date === today ? ' today' : '')
  const total = spent.value === null ? '' : 'S' + dollars(spent.value) + (spent.missing ? '*' : '')
  const bar = (text: string, value: number | null, top: number) => (
    <>
      {text}
      <i style={{ height: value === null ? 0 : Math.round((44 * value) / top) }} />
    </>
  )
  // Something not marked as gone, with no day this week, isn't a week without aches.
  let sick = 'Not loaded'
  if (aches !== null) sick = !aches && unsettled ? 'No news' : plural(aches, 'ache', 'aches')
  const trained = weekTraining(training, today, days)
  const dated = byDay(training, today)
  const summary = [
    'The last seven days.',
    eaten ? `${eaten} kcal a day before today${averageMissing ? ', with some values missing' : ''}.` : 'No daily average yet.',
    aches === null || (!aches && unsettled) ? sickLine(data, today) : sick + '.',
    total ? `${total} spent on food.` : 'No food prices this week.',
    'Training. ' + [trained, dated && worked(dated, days)].filter(Boolean).join('. ') + '.',
    'Open daily totals for details.',
  ].join(' ')
  return (
    <div className="hub-chart" role="img" aria-label={summary}>
      <span />
      {days.map((d) => (
        <span key={d.date} className={'hub-day' + column(d.date)}>
          {dateLabel(d.date, { weekday: 'short' })}
          <b>{Number(d.date.slice(8))}</b>
        </span>
      ))}
      <span className="hub-key food">
        Food
        <small>{eaten ? eaten + ' kcal a day' + mark : 'No average yet'}</small>
      </span>
      {days.map((d) => (
        <span key={d.date} className={'hub-bar food' + column(d.date)}>
          {bar(amount(d, d.kcal, d.kcalMissing, short), d.kcal, kcalPeak)}
        </span>
      ))}
      <span className="hub-key body">
        Body
        <small>{sick}</small>
      </span>
      {aches === null ? (
        <>
          <span className="hub-unread">Couldn’t load your feelings</span>
          <span className="hub-unread today" />
        </>
      ) : (
        days.map((d) => <span key={d.date} className={'hub-dot' + (d.bouts.length ? ' hit' : '') + column(d.date)} />)
      )}
      <span className="hub-key money">
        Food cost
        <small>{total ? total + ' total' : 'No prices yet'}</small>
      </span>
      {days.map((d) => (
        <span key={d.date} className={'hub-bar money' + column(d.date)}>
          {bar(amount(d, d.cents, d.centsMissing, dollars), d.cents, centsPeak)}
        </span>
      ))}
      <TrainingRow days={days} today={today} training={training} />
    </div>
  )
}

export function Home({
  diary, today, training, now, withBills = false, notices, nav, goHome, openFood, openBody, openMoney, openWeek,
}: CoachProps & {
  now: Date
  withBills?: boolean // whether Har Kow is counting the regular bills, as set on his pages
  notices: ReactNode
  nav: ReactNode
  goHome: () => void
  openFood: () => void
  openBody: () => void
  openMoney: () => void
  openWeek: () => void
}) {
  const { count, totals, lastCaffeine } = foodToday(diary.entries, today)
  const body = bodyCard(bodyNow(diary.feelings, today))
  const data = week(diary.entries, diary.feelings, today)
  const partial = data.days.some((d) => d.logged && (d.kcalMissing || d.centsMissing))
  return (
    <div className="hub">
      <main>
        <header>
          <h1>
            <button onClick={goHome}>
              BellyAbs
              <small>v{version}</small>
            </button>
          </h1>
          <time dateTime={today}>
            <CalendarDays size={17} /> {dateLabel(today)}
          </time>
        </header>
        {notices}
        <Friends diary={diary} today={today} now={now} training={training} withBills={withBills} />
        <section className="hub-doors" aria-label="Today">
          <Door
            tone="food"
            icon={<Soup size={26} />}
            title="Food"
            metric={
              <>
                {count ? totalText(totals, 'kcal').replace(' kcal', '') : '0'} <small>kcal today</small>
              </>
            }
            detail={
              lastCaffeine
                ? `Caffeine ${totalText(totals, 'caffeine')}, last at ${displayTime(lastCaffeine)}`
                : count
                  ? plural(count, 'entry', 'entries') + ' logged today'
                  : 'No entries logged today'
            }
            open={openFood}
          />
          <Door tone="body" icon={<HeartPulse size={26} />} title="Body" {...body} open={openBody} />
          <Door tone="money" icon={<Wallet size={26} />} title="Money" {...moneyCard(diary, today, withBills)} open={openMoney} />
          <TrainingDoor training={training} />
        </section>
        <section className="hub-week" aria-labelledby="hub-week-title">
          <div className="hub-week-heading">
            <div>
              <h2 id="hub-week-title">Your week, all together</h2>
              <p>{sickLine(data, today)}</p>
            </div>
            <button aria-label="View daily totals for the week" onClick={openWeek}>
              <Expand size={21} />
            </button>
          </div>
          <Chart data={data} today={today} training={training} />
          {partial && <small className="hub-note">? means not known. * means some are missing.</small>}
        </section>
        <TrainingGrid training={training} />
      </main>
      {nav}
    </div>
  )
}

export function WeekTotals({ diary, today, training }: Readonly<CoachProps>) {
  const { days } = week(diary.entries, diary.feelings, today)
  const label = (day: string) => dateLabel(day, { day: 'numeric', month: 'short' })
  const dated = byDay(training, today)
  return (
    <div className="hub-totals">
      <table>
        <caption>
          {label(days[0].date)} – {label(today)}
        </caption>
        <thead>
          <tr>
            <th scope="col">Day</th>
            <th scope="col">kcal</th>
            <th scope="col">Body</th>
            <th scope="col">Food cost</th>
            <th scope="col">Training</th>
          </tr>
        </thead>
        <tbody>
          {days.map((d) => (
            <tr key={d.date}>
              <th scope="row">{dateLabel(d.date, { weekday: 'short', day: 'numeric' })}</th>
              <td>{amount(d, d.kcal, d.kcalMissing, (v) => Math.round(v).toLocaleString('en-SG'), '–')}</td>
              <td>{!diary.feelings ? '?' : d.bouts.map((f) => f.name).join(', ') || '–'}</td>
              <td>{amount(d, d.cents, d.centsMissing, money, '–')}</td>
              <td>{dated ? sessions(dated, d.date) || '–' : '?'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>{trainingNote(training, today)}</p>
      {!diary.feelings && <p>Your feelings couldn’t be loaded.</p>}
      <p>Today is still in progress. The daily average uses earlier days with known calories.</p>
      <p>– means nothing recorded, ? means not known and * means some are missing.</p>
    </div>
  )
}

export function LogChoices({ now, doctor, ate, felt, spent }: {
  now: Date
  doctor: string
  ate: () => void
  felt: () => void
  spent: () => void
}) {
  const choices = [
    ['food', baoPicture(now), 'I ate something', ate],
    ['body', doctor, 'I feel something', felt],
    ['money', kowPicture(now), 'I spent something', spent],
  ] as const
  return (
    <div className="hub-choices">
      {choices.map(([tone, picture, label, choose]) => (
        <button key={tone} className={tone} onClick={choose}>
          <img src={picture} alt="" />
          {label}
          <ChevronRight size={18} />
        </button>
      ))}
    </div>
  )
}
