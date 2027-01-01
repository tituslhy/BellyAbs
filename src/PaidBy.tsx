import type { Payment } from './diary'
import { LONGEST_MERCHANT, paidLabel, type Card } from './money'

/** The shop as it should be saved: trimmed, and unknown rather than blank. */
export const tidyPaid = <T extends Payment>(record: T): T =>
  record.merchant == null ? record : { ...record, merchant: record.merchant.trim() || null }

/** How something was paid. Leaving a choice alone, or tapping it again, keeps it unknown. */
export function PaidBy({ value, cards, onChange }: {
  value: Payment
  cards: Card[]
  onChange: (payment: Payment) => void
}) {
  const { method, merchant, online } = value
  const own = cards.filter((card) => !card.removed).sort((a, b) => a.name.localeCompare(b.name))
  const choices = ['paynow', 'cash', 'nets', ...(own.length ? own.map((card) => 'card:' + card.id) : ['card'])]
  // A card that was since removed stays on what it paid for.
  if (method && !choices.includes(method)) choices.push(method)
  // The shop and where it was paid matter for what a card gives back, so they are asked only then.
  const detail = !!method?.startsWith('card') || merchant != null || online != null
  return (
    <>
      <div role="group" aria-label="Paid by">
        Paid by
        <div className="ef-paid">
          {choices.map((choice) => (
            <button type="button" key={choice} aria-pressed={method === choice} onClick={() => onChange({ method: method === choice ? null : choice })}>
              {paidLabel(choice, cards)}
            </button>
          ))}
        </div>
      </div>
      {detail && (
        <>
          <label>
            Where (optional){' '}
            <input
              maxLength={LONGEST_MERCHANT}
              placeholder="Shop or app"
              value={merchant ?? ''}
              onChange={(event) => onChange({ merchant: event.target.value })}
            />
          </label>
          <div role="group" aria-label="In person or online">
            <div className="ef-paid">
              {([['In person', false], ['Online', true]] as const).map(([label, choice]) => (
                <button type="button" key={label} aria-pressed={online === choice} onClick={() => onChange({ online: online === choice ? null : choice })}>
                  {label}
                </button>
              ))}
            </div>
          </div>
        </>
      )}
    </>
  )
}
