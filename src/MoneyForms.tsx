// Adding and changing what Har Kow keeps by hand: one-off spending, regular bills and card nicknames.
import { useEffect, useState, type FormEvent } from 'react'
import { CreditCard, Trash2 } from 'lucide-react'
import { FormFooter, saveProblem } from './FormFooter'
import {
  cardName, categories, expenseCategories, firstMonth, LONGEST_CARD, monthOf, shiftMonth,
  type Bill, type Expense, type ExpenseCategory,
} from './money'
import { monthName } from './kow'
import { PaidBy } from './PaidBy'

export type ExpenseDraft = Omit<Expense, 'category' | 'cents'> & { category?: ExpenseCategory; cents: number | null }
export type BillDraft = Omit<Bill, 'category' | 'cents' | 'day' | 'from'> &
  { category?: ExpenseCategory; cents: number | null; day: number | null; from: string | null }

type Common = {
  editing: boolean
  cards: string[]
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
  return (
    <label>
      Amount
      <span className="ef-input">
        S$
        <input
          type="number"
          inputMode="decimal"
          aria-label="Amount"
          aria-description="Singapore dollars"
          required
          min="0.01"
          max="9999999999"
          step="0.01"
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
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

export function ExpenseForm({ initial, editing, cards, viewOnly, onSignIn, onSave, onDelete }: Common & {
  initial: ExpenseDraft
  onSave: (expense: Expense) => Promise<void>
}) {
  const [draft, setDraft] = useState(initial)
  const [amount, setAmount] = useState(() => amountText(initial.cents))
  const { confirming, setConfirming, busy, error, setError, disabled, persist } = useSaving(viewOnly, onSignIn)

  function submit(event: FormEvent) {
    event.preventDefault()
    if (confirming) return
    const { category } = draft
    if (!category) return setError('Pick a category first.')
    void persist('save', () => onSave({
      ...draft, category, name: draft.name.trim(), note: draft.note.trim(), cents: Math.round(Number(amount) * 100),
    }))
  }

  return (
    <form className="entry-form" onSubmit={submit} autoComplete="off">
      <fieldset disabled={disabled}>
        <label>
          What was it?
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
            Date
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
        <p className="ef-hint">Meals go in the food diary and medical bills in “Feeling something”. Both show up here by themselves.</p>
        <PaidBy value={draft.method} cards={cards} onChange={(method) => setDraft({ ...draft, method })} />
        <label>
          Notes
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

export function BillForm({ initial, editing, today, cards, viewOnly, onSignIn, onSave, onDelete }: Common & {
  initial: BillDraft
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

  function submit(event: FormEvent) {
    event.preventDefault()
    if (confirming) return
    const { category } = draft
    if (!category) return setError('Pick a category first.')
    void persist('save', () => onSave({
      ...draft, category, from, name: draft.name.trim(), day: Number(day), cents: Math.round(Number(amount) * 100),
    }))
  }

  return (
    <form className="entry-form" onSubmit={submit} autoComplete="off">
      <fieldset disabled={disabled}>
        <label>
          What is it?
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
            Day of the month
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
            First month
            <select value={from} onChange={(event) => setDraft({ ...draft, from: event.target.value })}>
              {[thisMonth, shiftMonth(thisMonth, 1)].map((month) => (
                <option key={month} value={month}>{monthName(month, { month: 'long', year: 'numeric' })}</option>
              ))}
            </select>
          </label>
        )}
        <Categories value={draft.category} choose={(category) => { setError(''); setDraft({ ...draft, category }) }} />
        <PaidBy value={draft.method} cards={cards} onChange={(method) => setDraft({ ...draft, method })} />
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

/** The person's cards, by nickname, under You. */
export function Cards({ cards, viewOnly, add, remove }: {
  cards: string[] | undefined // left out when they couldn't be read
  viewOnly: boolean
  add: (name: string) => Promise<void>
  remove: (name: string) => Promise<void>
}) {
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const disabled = viewOnly || busy

  async function run(work: () => Promise<void>, problem: string) {
    setBusy(true)
    setError('')
    try {
      await work()
    } catch {
      setError(problem)
    } finally {
      setBusy(false)
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    const name = cardName(draft)
    if (!name) return setError(`Use a short nickname of up to ${LONGEST_CARD} characters, and never a card number.`)
    void run(async () => {
      await add(name)
      setDraft('')
    }, 'Couldn’t add that card. Try again.')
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
          {cards.map((card) => (
            <div className="fav" key={card}>
              <b>{card}</b>
              <button
                disabled={disabled}
                aria-label={'Remove ' + card + ' from cards'}
                onClick={() => void run(() => remove(card), 'Couldn’t remove that card. Try again.')}
              >
                <Trash2 size={18} />
              </button>
            </div>
          ))}
          <form onSubmit={submit}>
            <label>
              Card nickname
              <input disabled={disabled} maxLength={LONGEST_CARD} placeholder="e.g. Blue card" value={draft} onChange={(event) => setDraft(event.target.value)} />
            </label>
            <button className="primary" disabled={disabled || !draft.trim()}>Add card</button>
          </form>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  )
}
