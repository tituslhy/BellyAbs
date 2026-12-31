import { useState, type FormEvent } from 'react'
import { Check, ChevronDown, Coffee, Heart, Soup, Trash2 } from 'lucide-react'
import type { Entry } from './diary'
import './entry.css'

type Props = {
  initial: Entry
  editing: boolean
  favourites: Entry[]
  onSave: (entry: Entry, favourite: boolean) => Promise<void>
  onDelete: () => Promise<void>
}

const nutrients = [
  ['kcal', 'Energy', 'kcal'],
  ['caffeine', 'Caffeine', 'mg'],
  ['protein', 'Protein', 'g'],
  ['carbs', 'Carbs', 'g'],
  ['fat', 'Fat', 'g'],
  ['fibre', 'Fibre', 'g'],
  ['sugar', 'Sugar', 'g'],
  ['sodium', 'Sodium', 'mg'],
] as const

const portions = [
  ['All', 100],
  ['Half', 50],
  ['Quarter', 25],
] as const

function draftFor(entry: Entry) {
  return {
    ...entry,
    portion: String(Math.round(entry.portion * 100)),
    cents: entry.cents === null ? '' : (entry.cents / 100).toFixed(2),
    kcal: String(entry.kcal ?? ''),
    caffeine: String(entry.caffeine ?? ''),
    protein: String(entry.protein ?? ''),
    carbs: String(entry.carbs ?? ''),
    fat: String(entry.fat ?? ''),
    fibre: String(entry.fibre ?? ''),
    sugar: String(entry.sugar ?? ''),
    sodium: String(entry.sodium ?? ''),
  }
}

function amount(value: string) {
  return value === '' ? null : Number(value)
}

export function EntryForm({ initial, editing, favourites, onSave, onDelete }: Props) {
  const [draft, setDraft] = useState(() => draftFor(initial))
  const [favourite, setFavourite] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [recipeName, setRecipeName] = useState(initial.name)
  const [checkRename, setCheckRename] = useState(false)

  function chooseFavourite(recipe: Entry) {
    setRecipeName(recipe.name)
    setCheckRename(false)
    setDraft({ ...draftFor(recipe), id: initial.id, date: draft.date, time: draft.time })
    setFavourite(false)
    setError('')
  }

  async function persist(action: 'save' | 'delete') {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      if (action === 'delete') {
        await onDelete()
      } else {
        await onSave(
          {
            ...draft,
            name: draft.name.trim(),
            source: draft.source.trim(),
            note: draft.note.trim(),
            portion: Number(draft.portion) / 100,
            cents: draft.cents === '' ? null : Math.round(Number(draft.cents) * 100),
            kcal: amount(draft.kcal),
            caffeine: amount(draft.caffeine),
            protein: amount(draft.protein),
            carbs: amount(draft.carbs),
            fat: amount(draft.fat),
            fibre: amount(draft.fibre),
            sugar: amount(draft.sugar),
            sodium: amount(draft.sodium),
          },
          favourite,
        )
      }
    } catch {
      setError(
        `Couldn’t ${action} this entry on this device. Your changes are still here. Please try again.`,
      )
    } finally {
      setBusy(false)
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (confirming || checkRename) return
    if (recipeName && draft.name.trim() !== recipeName && nutrients.some(([key]) => draft[key] !== '')) {
      setCheckRename(true)
      return
    }
    void persist('save')
  }

  function clearNutrition() {
    const next = { ...draft, source: '' }
    for (const [key] of nutrients) next[key] = ''
    setDraft(next)
    setRecipeName('')
    setCheckRename(false)
  }

  function nutrientField([key, name, unit]: (typeof nutrients)[number]) {
    return (
      <label key={key}>
        {name}
        <span className="ef-input">
          <input
            aria-label={name}
            aria-description={unit}
            type="number"
            inputMode="decimal"
            min="0"
            step="any"
            placeholder="—"
            value={draft[key]}
            onChange={(event) => setDraft({ ...draft, [key]: event.target.value })}
          />
          {unit}
        </span>
      </label>
    )
  }

  return (
    <form
      className="entry-form"
      onSubmit={submit}
      onChange={() => setCheckRename(false)}
      autoComplete="off"
    >
      <fieldset disabled={busy}>
        <label>
          Name
          <input
            required
            pattern=".*\S.*"
            title="Enter a food or drink name"
            placeholder="Chicken rice, extra egg"
            value={draft.name}
            onChange={(event) => setDraft({ ...draft, name: event.target.value })}
          />
        </label>
        {!editing && favourites.length > 0 && (
          <div className="ef-recipes" role="group" aria-label="Favourites">
            {favourites.map((recipe) => (
              <button type="button" key={recipe.id} onClick={() => chooseFavourite(recipe)}>
                <Heart size={15} fill="currentColor" aria-hidden="true" />
                <span>{recipe.name}</span>
              </button>
            ))}
          </div>
        )}
        <div className="ef-row">
          <div className="ef-kind" role="group" aria-label="Type">
            <button
              type="button"
              aria-pressed={draft.kind === 'food'}
              onClick={() => setDraft({ ...draft, kind: 'food' })}
            >
              <Soup aria-hidden="true" size={21} /> Food
            </button>
            <button
              type="button"
              aria-pressed={draft.kind === 'drink'}
              onClick={() => setDraft({ ...draft, kind: 'drink' })}
            >
              <Coffee aria-hidden="true" size={21} /> Drink
            </button>
          </div>
          <label>
            Amount paid
            <span className="ef-input">
              S$
              <input
                type="number"
                inputMode="decimal"
                aria-label="Amount paid"
                aria-description="Singapore dollars"
                min="0"
                step="0.01"
                placeholder="Unknown"
                value={draft.cents}
                onChange={(event) => setDraft({ ...draft, cents: event.target.value })}
              />
            </span>
          </label>
        </div>
        <div className="ef-row">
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
          <label>
            Time
            <input
              type="time"
              required
              value={draft.time}
              onChange={(event) => setDraft({ ...draft, time: event.target.value })}
            />
          </label>
        </div>
        <div role="group" aria-label="Portion consumed">
          Portion consumed
          <div className="ef-portion">
            {portions.map(([name, value]) => (
              <button
                type="button"
                key={name}
                aria-pressed={Number(draft.portion) === value}
                onClick={() => setDraft({ ...draft, portion: String(value) })}
              >
                {name}
              </button>
            ))}
            <label className="ef-input">
              <input
                required
                aria-label="Portion (%)"
                type="number"
                inputMode="numeric"
                min="1"
                max="100"
                value={draft.portion}
                onChange={(event) => setDraft({ ...draft, portion: event.target.value })}
              />
              %
            </label>
          </div>
        </div>

        <div className="ef-serving">
          <strong>Nutrition per full serving</strong>
          <p>
            {draft.source || 'Leave unknown values blank.'} Your portion adjusts nutrition and caffeine.
            The price stays the same.
          </p>
        </div>
        <div className="ef-row">{nutrients.slice(0, 2).map(nutrientField)}</div>
        <details>
          <summary>
            More nutrients and notes <ChevronDown size={19} aria-hidden="true" />
          </summary>
          <div className="ef-extra">
            <div className="ef-row">{nutrients.slice(2).map(nutrientField)}</div>
            <label>
              Source
              <input
                placeholder="e.g. Package label"
                value={draft.source}
                onChange={(event) => setDraft({ ...draft, source: event.target.value })}
              />
            </label>
            <label>
              Notes
              <textarea
                rows={2}
                value={draft.note}
                onChange={(event) => setDraft({ ...draft, note: event.target.value })}
              />
            </label>
          </div>
        </details>
        <label className="ef-favourite">
          <input
            type="checkbox"
            checked={favourite}
            onChange={(event) => setFavourite(event.target.checked)}
          />
          Save as favourite
        </label>
      </fieldset>

      <div className="ef-footer" key={checkRename ? 'rename' : confirming ? 'delete' : 'save'}>
        {error && <p role="alert">{error}</p>}
        {checkRename ? (
          <>
            <p role="status">Keep the nutrition values from {recipeName}?</p>
            <button type="button" disabled={busy} onClick={clearNutrition}>
              Clear values
            </button>
            <button
              type="button"
              disabled={busy}
              className="ef-save"
              onClick={() => void persist('save')}
            >
              Keep and save
            </button>
          </>
        ) : confirming ? (
          <>
            <p role="status">Delete this entry from your diary?</p>
            <button type="button" disabled={busy} onClick={() => setConfirming(false)}>
              Cancel
            </button>
            <button
              type="button"
              className="ef-danger"
              disabled={busy}
              onClick={() => void persist('delete')}
            >
              Confirm delete
            </button>
          </>
        ) : (
          <>
            {editing && (
              <button
                type="button"
                aria-label="Delete entry"
                disabled={busy}
                className="ef-trash"
                onClick={() => setConfirming(true)}
              >
                <Trash2 size={20} aria-hidden="true" />
              </button>
            )}
            <button className="ef-save" type="submit" disabled={busy}>
              <Check size={21} aria-hidden="true" /> {busy ? 'Saving…' : 'Save entry'}
            </button>
          </>
        )}
      </div>
    </form>
  )
}
