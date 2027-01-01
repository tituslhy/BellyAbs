// What the cards gave back, and which to use next. Every figure is an estimate from what was logged.
import { useState, type FormEvent } from 'react'
import { CreditCard } from 'lucide-react'
import type { Diary } from './diary'
import { kowTip } from './kow'
import { dollars, monthOf } from './money'
import {
  rewards, spendKinds, whichCard, type CapUse, type CardMonth, type Option, type RateVersion, type SpendKind,
} from './rewards'
import { dateLabel } from './summary'

type Kind = RateVersion['kind']
const signed = (cents: number) => (cents < 0 ? '−' : '') + dollars(Math.abs(cents))
const earned = (units: number, kind: Kind) =>
  kind === 'miles' ? `${units.toLocaleString('en-SG')} ${units === 1 ? 'mile' : 'miles'}` : `${dollars(units)} back`
const checked = (asOf: string) => dateLabel(asOf, { day: 'numeric', month: 'short', year: 'numeric' })

type SaveMileValue = (cardId: string, value: number) => Promise<void>

function MileValue({ card, viewOnly, save }: { card: CardMonth; viewOnly: boolean; save: SaveMileValue }) {
  const [draft, setDraft] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (viewOnly || busy || draft === undefined) return
    setBusy(true)
    setError('')
    try {
      await save(card.card.id, Number(draft))
      setDraft(undefined)
    } catch {
      setError('Couldn’t save that. Try again.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <form className="kow-mile" onSubmit={submit}>
      <label>
        A mile is worth S${' '}
        <input
          type="number"
          inputMode="decimal"
          aria-label={'Value of a mile on ' + card.card.name}
          required
          min="0"
          max="1"
          step="0.001"
          disabled={viewOnly || busy}
          value={draft ?? String(card.mileValue)}
          onChange={(event) => setDraft(event.target.value)}
        />
      </label>
      {draft !== undefined && <button type="submit" disabled={viewOnly || busy}>Save</button>}
      {error && <p role="alert">{error}</p>}
    </form>
  )
}

function Cap({ cap, kind }: { cap: CapUse; kind: Kind }) {
  const of = kind === 'miles' ? `${cap.used.toLocaleString('en-SG')} of ${earned(cap.most, kind)}` : `${dollars(cap.used)} of ${dollars(cap.most)}`
  return (
    <p className="kow-rate-line">
      {cap.name} bonus: {of} used
      {cap.used >= cap.most ? ', so no more this month' : cap.waiting > 0 && ` · ${earned(cap.waiting, kind)} waiting on the minimum`}
    </p>
  )
}

function CardLine({ card, viewOnly, saveMileValue }: { card: CardMonth; viewOnly: boolean; saveMileValue?: SaveMileValue }) {
  const { kind, min } = card
  return (
    <li className="kow-rate">
      <div className="kow-rate-top">
        <strong>{card.card.name}</strong>
        <b>{earned(card.sure, kind)}</b>
      </div>
      {min && (
        <>
          <span className="kow-bar" aria-hidden="true">
            <i style={{ width: Math.min(100, (100 * card.spentCents) / min.needed) + '%' }} />
          </span>
          <p className="kow-rate-line">
            {min.met
              ? `Minimum of ${dollars(min.needed)} reached`
              : card.over ? `Minimum of ${dollars(min.needed)} not reached, with ${dollars(card.spentCents)} counted`
              : `${dollars(card.spentCents)} of the ${dollars(min.needed)} minimum · ${dollars(min.needed - card.spentCents)} to go`}
          </p>
        </>
      )}
      {card.reach > card.sure && <p className="kow-rate-line">{earned(card.reach, kind)} if the minimum is met</p>}
      {card.caps.map((cap) => <Cap key={cap.name} cap={cap} kind={kind} />)}
      <p className="kow-rate-line">
        {card.count === 1 ? '1 purchase' : card.count + ' purchases'} counted, {dollars(card.spentCents)}
        {card.left.count > 0 && ` · ${dollars(card.left.cents)} earns nothing on this card`}
      </p>
      {card.unpriced > 0 && (
        <p className="kow-rate-line">{card.unpriced} with no price noted, so these figures are at least this much.</p>
      )}
      {card.noShop > 0 && (
        <p className="kow-rate-line">
          {card.noShop === 1 ? '1 has' : card.noShop + ' have'} no shop noted, so a shop bonus may be missing.
        </p>
      )}
      {kind === 'miles' && (saveMileValue
        ? <MileValue card={card} viewOnly={viewOnly} save={saveMileValue} />
        : <p className="kow-rate-line">A mile taken as S${card.mileValue}</p>)}
      <p className="kow-rate-line">Rates as of {checked(card.asOf)}</p>
    </li>
  )
}

/** One month, card by card. Nothing shows until there is a card to talk about. */
export function CardRewards({ diary, month, today, viewOnly = true, saveMileValue }: {
  diary: Diary
  month: string
  today: string
  viewOnly?: boolean
  saveMileValue?: SaveMileValue
}) {
  const rates = diary.money?.rates
  const inUse = diary.money?.cards.filter((card) => !card.removed) ?? []
  if (!diary.money || (!inUse.length && !rates?.length)) return null
  if (!rates) {
    return (
      <section className="kow-card">
        <h2>Card rewards</h2>
        <p>Card rewards couldn’t be loaded, so there is nothing to show. Your money records are fine.</p>
      </section>
    )
  }
  const found = rewards(diary, rates, month, today)
  const current = month === monthOf(today)
  const tip = current && saveMileValue ? kowTip(found.cards, diary.preferences, today) : undefined
  return (
    <section className="kow-card">
      <div className="kow-heading">
        <h2><CreditCard size={20} aria-hidden="true" /> Card rewards</h2>
        <span>Estimate</span>
      </div>
      {tip && <p className="kow-tip">{tip}</p>}
      {found.cards.length === 0 && <p>No card has its rates saved yet. Tell Claude what each one gives.</p>}
      <ul>
        {found.cards.map((card) => (
          <CardLine key={card.card.id} card={card} viewOnly={viewOnly} saveMileValue={saveMileValue} />
        ))}
      </ul>
      {!diary.feelings && <p className="kow-gap">Medical bills couldn’t be loaded, so they aren’t counted.</p>}
      {found.cards.length > 0 && found.without.length > 0 && (
        <p>No rates saved for {found.without.map((card) => card.name).join(', ')}.</p>
      )}
      {found.cards.length > 0 && found.uncounted > 0 && (
        <p>{dollars(found.uncounted)} was paid by a card not named, or with nothing noted, so it counts for no card.</p>
      )}
      {found.cards.length > 0 && <p>Only what’s logged counts. Your bank’s own figures can differ.</p>}
    </section>
  )
}

function Choice({ option, best }: { option: Option; best?: boolean }) {
  const { kind, sure, reach } = option
  return (
    <li className={best ? 'kow-choice best' : 'kow-choice'}>
      <div className="kow-rate-top">
        <strong>{option.card.name}</strong>
        <b>{option.excluded ? 'Nothing' : earned(sure.earned, kind)}</b>
      </div>
      {option.shop && <p className="kow-rate-line">Only for: {option.shop}</p>}
      {option.excluded && <p className="kow-rate-line">This card earns nothing on that.</p>}
      {kind === 'miles' && !option.excluded && <p className="kow-rate-line">Worth about {signed(sure.value + option.fee)}</p>}
      {option.fee > 0 && (
        <p className="kow-rate-line">Less a {dollars(option.fee)} foreign fee: {signed(sure.value)} in all</p>
      )}
      {option.togo > 0 && reach.earned > sure.earned && (
        <p className="kow-rate-line">
          {earned(reach.earned, kind)} if this month’s minimum is met ({dollars(option.togo)} to go)
        </p>
      )}
      {option.usedUp.length > 0 && <p className="kow-rate-line">{option.usedUp.join(', ')} bonus is used up</p>}
      {option.waitingFull.length > 0 && (
        <p className="kow-rate-line">{option.waitingFull.join(', ')} bonus is already full, waiting on the minimum</p>
      )}
      {option.releases > 0 && (
        <p className="kow-rate-line">Reaches the minimum, which also releases {earned(option.releases, kind)} already waiting</p>
      )}
      <p className="kow-rate-line">Rates as of {checked(option.asOf)}</p>
    </li>
  )
}

/** Which card for the next purchase, going by this month so far. */
export function WhichCard({ diary, today }: { diary: Diary; today: string }) {
  const [kind, setKind] = useState<SpendKind>()
  const [amount, setAmount] = useState('')
  const rates = diary.money?.rates
  if (!rates?.length || !diary.money?.cards.some((card) => !card.removed && rates.some((r) => r.id === card.id))) return null
  const cents = Math.round(Number(amount) * 100)
  const choice = kind && whichCard(diary, rates, today, kind, cents > 0 ? cents : undefined)
  return (
    <section className="kow-card">
      <h2>Which card next?</h2>
      <div className="kow-kinds" role="group" aria-label="What are you buying?">
        {(Object.keys(spendKinds) as SpendKind[]).map((id) => (
          <button type="button" key={id} aria-pressed={kind === id} onClick={() => setKind(id)}>
            {spendKinds[id]}
          </button>
        ))}
      </div>
      <label className="kow-amount-field">
        Amount, if you know it: S${' '}
        <input type="number" inputMode="decimal" min="0.01" step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} />
      </label>
      {choice && (
        <div aria-live="polite">
          <p>Estimate on {dollars(choice.cents)}, best first:</p>
          <ul>
            {choice.anywhere.map((option, index) => (
              <Choice key={option.card.id} option={option} best={index === 0 && option.sure.value > 0} />
            ))}
          </ul>
          {choice.shops.length > 0 && (
            <>
              <p>Better at these:</p>
              <ul>
                {choice.shops.map((option) => <Choice key={option.card.id + option.shop} option={option} />)}
              </ul>
            </>
          )}
          <p>A minimum is only worth reaching with things you’d buy anyway.</p>
        </div>
      )}
    </section>
  )
}
