import { paidLabel } from './money'

/** How something was paid. Leaving it alone, or tapping it again, keeps it unknown. */
export function PaidBy({ value, cards, onChange }: {
  value: string | null | undefined
  cards: string[]
  onChange: (method: string | null) => void
}) {
  const choices = ['paynow', ...(cards.length ? cards.map((card) => 'card:' + card) : ['card'])]
  // A card that was since removed stays on what it paid for.
  if (value && !choices.includes(value)) choices.push(value)
  return (
    <div role="group" aria-label="Paid by">
      Paid by
      <div className="ef-paid">
        {choices.map((method) => (
          <button type="button" key={method} aria-pressed={value === method} onClick={() => onChange(value === method ? null : method)}>
            {paidLabel(method)}
          </button>
        ))}
      </div>
    </div>
  )
}
