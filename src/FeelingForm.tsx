import { useEffect, useState, type FormEvent } from 'react'
import { ChevronDown } from 'lucide-react'
import { feelingTypes, type Feeling } from './diary'
import { typeNames } from './feelings'
import { TypeMark } from './FeelingList'
import { FormFooter, saveProblem } from './FormFooter'
import { PaidBy, tidyPaid } from './PaidBy'
import type { Card } from './money'
import { dateLabel } from './summary'

export type FeelingDraft = Omit<Feeling, 'type'> & { type?: Feeling['type'] }
type Props = {
  initial: FeelingDraft
  editing: boolean
  today: string
  cards: Card[]
  viewOnly: boolean
  onSignIn?: () => void
  onSave: (feeling: Feeling) => Promise<void>
  onDelete: () => Promise<void>
}

const levels = ['mild', 'meh', 'awful'] as const

/** Whether it is still there. Left open when an older bout is only being corrected, so its last day stays put. */
type Answer = 'there' | 'gone' | undefined

function firstAnswer({ over, last_day }: FeelingDraft, editing: boolean, today: string): Answer {
  if (!editing) return undefined
  if (over) return 'gone'
  return last_day === today ? 'there' : undefined
}

export function FeelingForm({ initial, editing, today, cards, viewOnly, onSignIn, onSave, onDelete }: Props) {
  const [draft, setDraft] = useState(() => ({
    ...initial,
    cents: initial.cents == null ? '' : (initial.cents / 100).toFixed(2),
    mc_days: String(initial.mc_days ?? ''),
  }))
  const [chosen, setChosen] = useState(() => firstAnswer(initial, editing, today))
  const [lastDay, setLastDay] = useState(editing ? initial.last_day : '')
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const disabled = viewOnly || !!onSignIn || busy
  const visit = draft.type === 'checkup'
  // Something new that began today is taken to be still there. For an earlier day only the person knows.
  const answer = chosen ?? (!editing && draft.date === today ? 'there' : undefined)
  useEffect(() => {
    if (!viewOnly) setError('')
  }, [viewOnly])

  async function persist(action: 'save' | 'delete') {
    if (disabled) return
    setBusy(true)
    setError('')
    try {
      if (action === 'delete') return await onDelete()
      if (!draft.type) return setError('Pick what it’s about first.')
      if (!visit && !answer && !editing) return setError('Is it still there, or has it gone?')
      const last = { there: today, gone: lastDay || draft.date, same: initial.last_day }[answer ?? 'same']
      await onSave({
        ...tidyPaid(draft),
        type: draft.type,
        name: draft.name.trim(),
        medicine: draft.medicine.trim(),
        note: draft.note.trim(),
        level: visit ? null : draft.level,
        last_day: visit || last < draft.date ? draft.date : last,
        over: visit || answer === 'gone',
        doctor: visit ? null : draft.doctor, // a check-up's own day says it
        mc_days: draft.mc_days === '' ? null : Number(draft.mc_days),
        cents: draft.cents === '' ? null : Math.round(Number(draft.cents) * 100),
      })
    } catch (reason) {
      setError(saveProblem(reason, action))
    } finally {
      setBusy(false)
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!confirming) void persist('save')
  }

  return (
    <form className="entry-form" onSubmit={submit} autoComplete="off">
      <fieldset disabled={disabled}>
        <label>
          What’s bothering you?
          <input
            required
            pattern=".*\S.*"
            title="Enter a few words"
            maxLength={200}
            placeholder="e.g. blocked nose"
            value={draft.name}
            onChange={(event) => setDraft({ ...draft, name: event.target.value })}
          />
        </label>
        <div role="group" aria-label="What it’s about">
          What it’s about
          <div className="ef-types">
            {feelingTypes.map((type) => (
              <button
                type="button"
                key={type}
                aria-pressed={draft.type === type}
                onClick={() => {
                  setError('')
                  setDraft({ ...draft, type })
                }}
              >
                <TypeMark type={type} /> {typeNames[type]}
              </button>
            ))}
          </div>
        </div>
        {!visit && (
          <div role="group" aria-label="How bad, at its worst">
            How bad, at its worst
            <div className="ef-portion">
              {levels.map((level) => (
                <button
                  type="button"
                  key={level}
                  aria-pressed={draft.level === level}
                  onClick={() => setDraft({ ...draft, level: draft.level === level ? null : level })}
                >
                  {level[0].toUpperCase() + level.slice(1)}
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="ef-row">
          <label>
            {visit ? 'Day of the visit' : 'Since'}
            <input
              type="date"
              required
              min="0001-01-01"
              max={today}
              value={draft.date}
              onChange={(event) => setDraft({ ...draft, date: event.target.value })}
            />
          </label>
          <label>
            Time, if known
            <input
              type="time"
              value={draft.time ?? ''}
              onChange={(event) => setDraft({ ...draft, time: event.target.value || null })}
            />
          </label>
        </div>
        {!visit && (
          <div role="group" aria-label="Still there?">
            Still there?
            <div className="ef-portion">
              <button
                type="button"
                aria-pressed={answer === 'there'}
                onClick={() => {
                  setError('')
                  setChosen('there')
                }}
              >
                Still there
              </button>
              <button
                type="button"
                aria-pressed={answer === 'gone'}
                onClick={() => {
                  setError('')
                  setChosen('gone')
                }}
              >
                It’s gone
              </button>
            </div>
            {editing && !answer && <p className="ef-hint">Last heard of on {dateLabel(initial.last_day)}.</p>}
          </div>
        )}
        {!visit && answer === 'gone' && (
          <label>
            Last day it bothered you
            <input
              type="date"
              required
              min={draft.date}
              max={today}
              value={lastDay || (draft.date === today ? today : '')}
              onChange={(event) => setLastDay(event.target.value)}
            />
          </label>
        )}
        <details>
          <summary>
            Medicine, doctor and notes <ChevronDown size={19} aria-hidden="true" />
          </summary>
          <div className="ef-extra">
            <label>
              Medicine you took
              <input
                maxLength={300}
                value={draft.medicine}
                onChange={(event) => setDraft({ ...draft, medicine: event.target.value })}
              />
            </label>
            <div className="ef-row">
              {!visit && (
                <label>
                  Saw a doctor on
                  <input
                    type="date"
                    min="0001-01-01"
                    max={today}
                    value={draft.doctor ?? ''}
                    onChange={(event) => setDraft({ ...draft, doctor: event.target.value || null })}
                  />
                </label>
              )}
              <label>
                Medical leave
                <span className="ef-input">
                  <input
                    type="number"
                    inputMode="numeric"
                    aria-label="Medical leave"
                    aria-describedby="leave-unit"
                    min="0"
                    max="365"
                    step="1"
                    placeholder="—"
                    value={draft.mc_days}
                    onChange={(event) => setDraft({ ...draft, mc_days: event.target.value })}
                  />
                  <span id="leave-unit">days</span>
                </span>
              </label>
            </div>
            <label>
              Medical bill
              <span className="ef-input">
                <span id="bill-unit">S$</span>
                <input
                  type="number"
                  inputMode="decimal"
                  aria-label="Medical bill"
                  aria-describedby="bill-unit"
                  min="0"
                  step="0.01"
                  placeholder="Optional"
                  value={draft.cents}
                  onChange={(event) => setDraft({ ...draft, cents: event.target.value })}
                />
              </span>
            </label>
            <p className="ef-hint">What you paid in all, after subsidies and claims. It stays out of your food spending.</p>
            <PaidBy value={draft} cards={cards} onChange={(paid) => setDraft({ ...draft, ...paid })} />
            <label>
              Anything else
              <textarea
                rows={2}
                maxLength={1500}
                value={draft.note}
                onChange={(event) => setDraft({ ...draft, note: event.target.value })}
              />
            </label>
          </div>
        </details>
      </fieldset>
      <FormFooter
        error={error}
        editing={editing}
        disabled={disabled}
        busy={busy}
        confirming={confirming}
        confirm={setConfirming}
        remove={() => void persist('delete')}
        onSignIn={onSignIn}
      />
    </form>
  )
}
