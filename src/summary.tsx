import { ChevronRight, Plus } from 'lucide-react'
import { blankEntry, summarise, type Entry } from './diary'

export const money = (cents: number) => 'S$' + (cents / 100).toFixed(2)
export function displayTime(time: string) {
  const hour = Number(time.slice(0, 2))
  return (hour % 12 || 12) + time.slice(2, 5) + (hour < 12 ? ' am' : ' pm')
}

export function dateLabel(
  day: string,
  options: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' },
) {
  return new Date(day + 'T12:00:00').toLocaleDateString('en-GB', options)
}

export const metrics = {
  kcal: ['Energy', 'kcal'],
  protein: ['Protein', 'g'],
  carbs: ['Carbs', 'g'],
  fat: ['Fat', 'g'],
  saturated_fat: ['Saturated fat', 'g'],
  caffeine: ['Caffeine', 'mg'],
  cents: ['Spent', ''],
  fibre: ['Fibre', 'g'],
  sugar: ['Sugar', 'g'],
  sodium: ['Sodium', 'mg'],
  cholesterol: ['Cholesterol', 'mg'],
} as const
export type Metric = keyof typeof metrics

export function totalText(totals: ReturnType<typeof summarise>, key: Metric) {
  const { value, missing } = totals[key]
  if (value === null) return '—'
  const formatted =
    key === 'cents'
      ? money(value)
      : value.toLocaleString('en-SG', { maximumFractionDigits: 1 }) + ' ' + metrics[key][1]
  return formatted + (missing ? '*' : '')
}

export function FoodArt({ index }: { index: number }) {
  return (
    <span
      aria-hidden="true"
      className="food-art"
      style={{ backgroundPosition: (index % 3) * 50 + '% ' + Math.floor(index / 3) * 50 + '%' }}
    />
  )
}

function picture(entry: Entry) {
  if (/chicken rice/i.test(entry.name)) return 6
  if (/toast/i.test(entry.name)) return 7
  if (/iced|peng|latte|frapp/i.test(entry.name)) return 8
  if (/kopi|coffee|espresso/i.test(entry.name) || entry.kind === 'drink') return 3
  if (/egg/i.test(entry.name)) return 0
  return 5
}

// Starting portions from the references linked in README. All values are editable.
export function Source({text}:{text:string}) {
  return <>{text.split(/(https:\/\/\S+)/i).map((part,i)=>i%2 && URL.canParse(part) ?
    <a key={i} href={part} target="_blank" rel="noreferrer">{new URL(part).hostname}</a> : part)}</>
}

export function quickMeals(day: string): Entry[] {
  return [
    {
      ...blankEntry(day),
      name: 'Kopi C siu dai',
      kind: 'drink' as const,
      kcal: 66,
      protein: 2,
      carbs: 10,
      fat: 2,
      caffeine: 110,
      source:
        'Rough estimate · 200 ml · SingaporeCalorie. Caffeine uses a generic brewed coffee estimate from SingHealth. Stall strength varies.',
    },
    {
      ...blankEntry(day),
      name: 'Chicken rice',
      kcal: 475,
      protein: 19.2,
      carbs: 70.7,
      fat: 11.6,
      fibre: 5.1,
      caffeine: 0,
      source: 'Estimate · steamed chicken rice, 323 g edible portion · SingaporeCalorie / SG FoodID',
    },
    {
      ...blankEntry(day),
      name: 'Kaya toast',
      kcal: 376,
      protein: 6.1,
      carbs: 40.7,
      fat: 20.5,
      caffeine: 0,
      source: 'Estimate · 94 g piece with butter · SingaporeCalorie / SG FoodID',
    },
  ]
}

export function QuickAdd({ items, open, disabled }: {
  items: Entry[]
  open: (item: Entry) => void
  disabled: boolean
}) {
  return (
    <section className="quick">
      <h3>Quick add</h3>
      <div className="shortcut-list">
        {items.map((entry) => (
          <button key={entry.id} disabled={disabled} onClick={() => open(entry)}>
            <FoodArt index={picture(entry)} />
            <span>{entry.name}</span>
            <Plus size={16} strokeWidth={3} />
          </button>
        ))}
      </div>
    </section>
  )
}

export function MealList({ items, edit }: { items: Entry[]; edit: (item: Entry) => void }) {
  return (
    <div className="meals">
      {items.map((entry) => (
        <button key={entry.id} onClick={() => edit(entry)}>
          <FoodArt index={picture(entry)} />
          <span className="meal-text">
            <strong>{entry.name}</strong>
            <span>
              {displayTime(entry.time)}
              {entry.portion !== 1 && ' · ' + Math.round(entry.portion * 100) + '%'}
              {entry.kcal !== null && ' · ' + totalText(summarise([entry]), 'kcal')}
            </span>
          </span>
          <b>{entry.cents === null ? '—' : money(entry.cents)}</b>
          <ChevronRight size={17} />
        </button>
      ))}
    </div>
  )
}

export function Summary({ items, details }: { items: Entry[]; details: () => void }) {
  const totals = summarise(items)
  const latest = items.find((x) => x.caffeine && x.caffeine > 0)
  const partial = (['kcal', 'protein', 'carbs', 'fat', 'caffeine', 'cents'] as const).some(
    (k) => totals[k].value !== null && totals[k].missing,
  )
  return (
    <section className="panel summary">
      <div className="section-heading">
        <h2>Daily totals</h2>
        <button className="inline" onClick={details}>
          Details <ChevronRight size={16} />
        </button>
      </div>
      <div className="energy">
        {items.length ? totalText(totals, 'kcal').replace(' kcal', '') : '0'} <small>kcal</small>
      </div>
      <div className="macros">
        {(['protein', 'carbs', 'fat'] as const).map((key, index) => (
          <div key={key}>
            <FoodArt index={index} />
            <div>
              <span>{metrics[key][0]}</span>
              <strong>{totalText(totals, key)}</strong>
            </div>
          </div>
        ))}
      </div>
      <div className="pair">
        <div>
          <FoodArt index={3} />
          <div>
            <span>Caffeine</span>
            <strong>{totalText(totals, 'caffeine')}</strong>
            {latest && <small>Last at {displayTime(latest.time)}</small>}
          </div>
        </div>
        <div>
          <FoodArt index={4} />
          <div>
            <span>Spent</span>
            <strong>{totalText(totals, 'cents')}</strong>
          </div>
        </div>
      </div>
      {partial && <small>* Some entries have missing values.</small>}
    </section>
  )
}

export function Details({ items }: { items: Entry[] }) {
  const totals = summarise(items)
  return (
    <div className="details">
      <p>Totals use the portions you logged. Prices reflect what you paid.</p>
      {(Object.keys(metrics) as Metric[]).map((key) => (
        <div key={key}>
          <span>{metrics[key][0]}</span>
          {totals[key].value === null ? (
            <b>Not available</b>
          ) : (
            <>
              <small>
                {items.length - totals[key].missing} of {items.length} entries
              </small>
              <b>{totalText(totals, key)}</b>
            </>
          )}
        </div>
      ))}
      <p>Totals only count known values. * means some are missing. Nutrition and caffeine are estimates.</p>
      {items
        .filter((e) => e.source)
        .map((e) => (
          <p key={e.id}>
            <b>{e.name}</b> · <Source text={e.source}/>
          </p>
        ))}
    </div>
  )
}
