// Adding and changing what Har Kow keeps by hand: one-off spending, regular bills and card nicknames.
import { useEffect, useId, useState, type FormEvent } from 'react'
import { Check, CreditCard, Pencil, Trash2 } from 'lucide-react'
import { FormFooter, saveProblem } from './FormFooter'
import {
  cardName, plainMethod, categories, expenseCategories, firstMonth, LONGEST_CARD, monthOf, shiftMonth,
  sameName, type Bill, type Card, type Expense, type ExpenseCategory,
} from './money'
import { newRecord } from './diary'
import { monthName } from './kow'
import { PaidBy, tidyPaid } from './PaidBy'

export type ExpenseDraft = Omit<Expense, 'category' | 'cents'> & { category?: ExpenseCategory; cents: number | null }
export type BillDraft = Omit<Bill, 'category' | 'cents' | 'day' | 'from'> &
  { category?: ExpenseCategory; cents: number | null; day: number | null; from: string | null }

type Common = {
  editing: boolean
  cards: Card[]
  viewOnly: boolean
  onSignIn?: () => void
  onDelete: () => Promise<void>
}

/** The parts both forms share: one save or delete at a time, and a failure that keeps what was typed. */
function useSaving(viewOnly: boolean, onSignIn?: () => void) {
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const disabled = viewOnly || !!onSignIn || busy
  useEffect(() => {
    if (!viewOnly) setError('')
  }, [viewOnly])
  async function persist(action: 'save' | 'delete', work: () => Promise<void>) {
    if (disabled) return
    setBusy(true)
    setError('')
    try {
      await work()
    } catch (reason) {
      setError(saveProblem(reason, action))
    } finally {
      setBusy(false)
    }
  }
  return { confirming, setConfirming, busy, error, setError, disabled, persist }
}

const amountText = (cents: number | null) => (cents === null ? '' : (cents / 100).toFixed(2))

function Amount({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const unit = useId()
  return (
    <label>
      Amount{' '}
      <span className="ef-input">
        S${' '}
        <input
          type="number"
          inputMode="decimal"
          aria-label="Amount"
          aria-describedby={unit}
          required
          min="0.01"
          max="9999999999"
          step="0.01"
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
        <span id={unit} hidden>Singapore dollars</span>
      </span>
    </label>
  )
}

function Categories({ value, choose }: { value?: ExpenseCategory; choose: (category: ExpenseCategory) => void }) {
  return (
    <div role="group" aria-label="Category">
      Category
      <div className="ef-types">
        {expenseCategories.map((id) => (
          <button type="button" key={id} aria-pressed={value === id} onClick={() => choose(id)}>
            {categories[id]}
          </button>
        ))}
      </div>
    </div>
  )
}

export function ExpenseForm({ initial, editing, cards, bills, viewOnly, onSignIn, onSave, onDelete }: Common & {
  initial: ExpenseDraft
  bills: Bill[]
  onSave: (expense: Expense) => Promise<void>
}) {
  const [draft, setDraft] = useState(initial)
  const [amount, setAmount] = useState(() => amountText(initial.cents))
  const { confirming, setConfirming, busy, error, setError, disabled, persist } = useSaving(viewOnly, onSignIn)
  const month = monthOf(draft.date)
  const coming = !editing && bills.find(
    (b) => sameName(b.name, draft.name) && month >= b.from && (!b.added_through || b.added_through < month),
  )

  function submit(event: FormEvent) {
    event.preventDefault()
    if (confirming) return
    const { category } = draft
    if (!category) return setError('Pick a category first.')
    void persist('save', () => onSave({
      ...tidyPaid(draft), category, name: draft.name.trim(), note: draft.note.trim(), cents: Math.round(Number(amount) * 100),
    }))
  }

  return (
    <form className="entry-form" onSubmit={submit} autoComplete="off">
      <fieldset disabled={disabled}>
        <label>
          What was it?{' '}
          <input
            required
            pattern=".*\S.*"
            title="Enter a few words"
            maxLength={200}
            placeholder="e.g. power and water bill"
            value={draft.name}
            onChange={(event) => setDraft({ ...draft, name: event.target.value })}
          />
        </label>
        <div className="ef-row">
          <Amount value={amount} onChange={setAmount} />
          <label>
            Date{' '}
            <input
              type="date"
              required
              min="0001-01-01"
              max="9999-12-31"
              value={draft.date}
              onChange={(event) => setDraft({ ...draft, date: event.target.value })}
            />
          </label>
        </div>
        <Categories value={draft.category} choose={(category) => { setError(''); setDraft({ ...draft, category }) }} />
        {coming && (
          <p className="ef-hint" role="status">
            “{coming.name}” is a regular bill that adds itself on day {coming.day}. Saving this too would count it twice.
          </p>
        )}
        <p className="ef-hint">Meals go in the food diary and medical bills in “Feeling something”. Both show up here by themselves.</p>
        <PaidBy value={draft} cards={cards} onChange={(paid) => setDraft({ ...draft, ...paid })} />
        <label>
          Notes{' '}
          <textarea rows={2} maxLength={1500} value={draft.note} onChange={(event) => setDraft({ ...draft, note: event.target.value })} />
        </label>
      </fieldset>
      <FormFooter
        error={error}
        editing={editing}
        disabled={disabled}
        busy={busy}
        confirming={confirming}
        confirm={setConfirming}
        remove={() => void persist('delete', onDelete)}
        onSignIn={onSignIn}
      />
    </form>
  )
}

export function BillForm({ initial, editing, today, cards, expenses, viewOnly, onSignIn, onSave, onDelete }: Common & {
  initial: BillDraft
  expenses: Expense[]
  today: string
  onSave: (bill: Bill) => Promise<void>
}) {
  const [draft, setDraft] = useState(initial)
  const [amount, setAmount] = useState(() => amountText(initial.cents))
  const [day, setDay] = useState(() => String(initial.day ?? ''))
  const { confirming, setConfirming, busy, error, setError, disabled, persist } = useSaving(viewOnly, onSignIn)
  // Until the person picks, it starts with the next time the day comes round, so nothing already paid is doubled.
  const from = draft.from ?? firstMonth(Number(day) || 31, today)
  const thisMonth = monthOf(today)
  const paid = !editing && expenses.some((e) => monthOf(e.date) === from && sameName(e.name, draft.name))

  function submit(event: FormEvent) {
    event.preventDefault()
    if (confirming) return
    const { category } = draft
    if (!category) return setError('Pick a category first.')
    void persist('save', () => onSave({
      ...tidyPaid(draft), category, from, name: draft.name.trim(), day: Number(day), cents: Math.round(Number(amount) * 100),
    }))
  }

  return (
    <form className="entry-form" onSubmit={submit} autoComplete="off">
      <fieldset disabled={disabled}>
        <label>
          What is it?{' '}
          <input
            required
            pattern=".*\S.*"
            title="Enter a few words"
            maxLength={200}
            placeholder="e.g. phone plan"
            value={draft.name}
            onChange={(event) => setDraft({ ...draft, name: event.target.value })}
          />
        </label>
        <div className="ef-row">
          <Amount value={amount} onChange={setAmount} />
          <label>
            Day of the month{' '}
            <input
              type="number"
              inputMode="numeric"
              required
              min="1"
              max="31"
              step="1"
              value={day}
              onChange={(event) => setDay(event.target.value)}
            />
          </label>
        </div>
        {!editing && (
          <label>
            First month{' '}
            <select aria-label="First month" value={from} onChange={(event) => setDraft({ ...draft, from: event.target.value })}>
              {[thisMonth, shiftMonth(thisMonth, 1)].map((month) => (
                <option key={month} value={month}>{monthName(month, { month: 'long', year: 'numeric' })}</option>
              ))}
            </select>
          </label>
        )}
        {paid && (
          <p className="ef-hint" role="status">
            {monthName(from)} already has “{draft.name.trim()}”. Start the month after, or it counts twice.
          </p>
        )}
        <Categories value={draft.category} choose={(category) => { setError(''); setDraft({ ...draft, category }) }} />
        <PaidBy value={draft} cards={cards} onChange={(paid) => setDraft({ ...draft, ...paid })} />
        <p className="ef-hint">
          {editing
            ? 'Changes apply to months not added yet. Deleting stops it, and months already added stay.'
            : 'It adds itself each month. For a shared bill, put in just your share.'}
        </p>
      </fieldset>
      <FormFooter
        error={error}
        editing={editing}
        disabled={disabled}
        busy={busy}
        confirming={confirming}
        confirm={setConfirming}
        remove={() => void persist('delete', onDelete)}
        onSignIn={onSignIn}
      />
    </form>
  )
}

const takeCursor = (field: HTMLInputElement | null) => field?.focus()

/** The person's cards, by nickname, under You. */
export function Cards({ cards, viewOnly, save }: {
  cards: Card[] | undefined // left out when they couldn't be read
  viewOnly: boolean
  save: (card: Card) => Promise<void>
}) {
  const [draft, setDraft] = useState('')
  const [renaming, setRenaming] = useState<{ id: string; name: string }>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const disabled = viewOnly || busy
  const own = (cards ?? []).filter((card) => !card.removed).sort((a, b) => a.name.localeCompare(b.name))

  async function run(card: Card, done?: () => void) {
    setBusy(true)
    setError('')
    try {
      await save(card)
      done?.()
    } catch {
      setError('Couldn’t save that card. Try again.')
    } finally {
      setBusy(false)
    }
  }

  /** Adds or renames. Every card keeps its own name, and adding a removed one brings it back. */
  function keep(text: string, id: string | undefined, done: () => void) {
    const name = cardName(text)
    if (plainMethod(text)) return setError('That is already a way to pay. Give the card a nickname of its own.')
    if (!name) return setError(`Use a short nickname of up to ${LONGEST_CARD} characters, and never a card number.`)
    const same = cards?.find((card) => card.id !== id && sameName(card.name, name))
    if (same && (id || !same.removed)) return setError('You already used that name for a card.')
    void run(same ? { id: same.id, name } : { id: id ?? newRecord('').id, name }, done)
  }

  return (
    <div className="cards">
      <h3>
        <CreditCard size={18} /> Cards
      </h3>
      {!cards ? (
        <p>Your cards couldn’t be loaded.</p>
      ) : (
        <>
          <p>Nicknames only, never card numbers. With none added, you get a plain “Credit card” choice.</p>
          {own.map((card) =>
            renaming?.id === card.id ? (
              <form
                className="fav"
                key={card.id}
                onSubmit={(event) => {
                  event.preventDefault()
                  keep(renaming.name, card.id, () => setRenaming(undefined))
                }}
              >
                <input
                  ref={takeCursor}
                  aria-label={'New name for ' + card.name}
                  disabled={disabled}
                  maxLength={LONGEST_CARD}
                  value={renaming.name}
                  onChange={(event) => setRenaming({ id: card.id, name: event.target.value })}
                />
                <button type="submit" aria-label="Save the name" disabled={disabled || !renaming.name.trim()}>
                  <Check size={18} />
                </button>
              </form>
            ) : (
              <div className="fav" key={card.id}>
                <b>{card.name}</b>
                <span>
                  <button type="button" disabled={disabled} aria-label={'Rename ' + card.name} onClick={() => setRenaming(card)}>
                    <Pencil size={18} />
                  </button>
                  <button
                    type="button"
                    disabled={disabled}
                    aria-label={'Remove ' + card.name + ' from cards'}
                    onClick={() => void run({ ...card, removed: true })}
                  >
                    <Trash2 size={18} />
                  </button>
                </span>
              </div>
            ),
          )}
          <form
            onSubmit={(event) => {
              event.preventDefault()
              keep(draft, undefined, () => setDraft(''))
            }}
          >
            <label>
              Card nickname{' '}
              <input disabled={disabled} maxLength={LONGEST_CARD} placeholder="e.g. Blue card" value={draft} onChange={(event) => setDraft(event.target.value)} />
            </label>
            <button type="submit" className="primary" disabled={disabled || !draft.trim()}>Add card</button>
          </form>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  )
}
