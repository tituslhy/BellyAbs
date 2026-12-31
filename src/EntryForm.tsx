import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Check, ChevronDown, Coffee, Heart, Soup, Sparkles, Trash2 } from 'lucide-react'
import { OfflineError } from './cloud'
import type { Entry } from './diary'
import { localMatch, parseDescription, searchMeal } from './estimate'
import { quickMeals, Source } from './summary'
import './entry.css'

type Props = {
  initial: Entry
  editing: boolean
  favourites: Entry[]
  viewOnly: boolean
  onSignIn?: () => void
  onSave: (entry: Entry, favourite: boolean) => Promise<void>
  onDelete: () => Promise<void>
}

const nutrients = [
  ['kcal', 'Energy', 'kcal'],
  ['caffeine', 'Caffeine', 'mg'],
  ['protein', 'Protein', 'g'],
  ['carbs', 'Carbs', 'g'],
  ['fat', 'Fat', 'g'],
  ['saturated_fat', 'Saturated fat', 'g'],
  ['fibre', 'Fibre', 'g'],
  ['sugar', 'Sugar', 'g'],
  ['sodium', 'Sodium', 'mg'],
  ['cholesterol', 'Cholesterol', 'mg'],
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
    saturated_fat: String(entry.saturated_fat ?? ''),
    fibre: String(entry.fibre ?? ''),
    sugar: String(entry.sugar ?? ''),
    sodium: String(entry.sodium ?? ''),
    cholesterol: String(entry.cholesterol ?? ''),
  }
}

function amount(value: string) {
  return value === '' ? null : Number(value)
}

export function EntryForm({ initial, editing, favourites, viewOnly, onSignIn, onSave, onDelete }: Props) {
  const [draft, setDraft] = useState(() => draftFor(initial))
  const [favourite, setFavourite] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [recipeName, setRecipeName] = useState(initial.name)
  const [checkRename, setCheckRename] = useState(false)
  const [lookup,setLookup]=useState<'ready'|'offer'|'searching'|'done'>('ready')
  const [notice,setNotice]=useState('')
  const disabled = viewOnly || !!onSignIn || busy || lookup === 'searching'
  const overrides=useRef(new Set<string>())
  const pending=useRef<AbortController|null>(null)
  useEffect(()=>()=>pending.current?.abort(),[])
  useEffect(() => {
    if (!viewOnly) setError('')
  }, [viewOnly])

  async function estimate() {
    const {name,cents}=parseDescription(draft.name)
    if(!name) return setNotice('Include the food or drink name.')
    setError('')
    const base={...draft,name}
    if(!overrides.current.has('cents') && cents!==null) base.cents=(cents/100).toFixed(2)
    setDraft(base)
    let match=localMatch(name,[...favourites,...quickMeals(draft.date)])
    if(!match && lookup!=='offer'){
      setLookup('offer')
      setNotice('No local match. Ask Bao sends the description to OpenAI and may use paid web search. You can also enter the values below.')
      return
    }
    if(!match) {
      const controller=new AbortController()
      pending.current=controller
      setLookup('searching')
      setNotice('Checking the serving and ingredients…')
      try {match=await searchMeal(name,controller.signal)}
      catch(err) {
        setLookup('offer')
        setNotice(err instanceof Error && err.message!=='Failed to fetch'?err.message:'Lookup unavailable. Your entry is still editable.')
        return
      }finally{pending.current=null}
    }
    const next={...base,name:match.name||name}
    for(const [key] of nutrients) {
      if(!overrides.current.has(key))next[key]=String(match[key]??'')
    }
    if(!overrides.current.has('kind') && match.kind)next.kind=match.kind
    if(!overrides.current.has('source'))next.source=match.source||''
    if(!overrides.current.has('cents') && !next.cents && match.cents!=null)next.cents=(match.cents/100).toFixed(2)
    if(!next.note && name!==next.name)next.note=name
    setDraft(next)
    setRecipeName(next.name)
    setLookup('done')
    setNotice('Review the estimate. You can change any value before saving.')
  }

  function chooseFavourite(recipe: Entry) {
    setLookup('done')
    setNotice('')
    setRecipeName(recipe.name)
    setCheckRename(false)
    setDraft({ ...draftFor(recipe), id: initial.id, date: draft.date, time: draft.time })
    setFavourite(false)
    setError('')
  }

  async function persist(action: 'save' | 'delete') {
    if (disabled) return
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
            saturated_fat: amount(draft.saturated_fat),
            fibre: amount(draft.fibre),
            sugar: amount(draft.sugar),
            sodium: amount(draft.sodium),
            cholesterol: amount(draft.cholesterol),
          },
          favourite,
        )
      }
    } catch (reason) {
      if (reason instanceof OfflineError) {
        const retry = action === 'save' ? 'It’s safe to save again.' : 'It’s safe to try deleting again.'
        setError(`Can’t reach your online diary. Your changes are still here. ${retry}`)
      } else {
        setError(`Couldn’t ${action} this entry online. Your changes are still here. Please try again.`)
      }
    } finally {
      setBusy(false)
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (disabled || confirming || checkRename) return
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
      onChange={(event) => {
        setCheckRename(false)
        if(event.target instanceof HTMLInputElement) {
          const field=event.target.getAttribute('aria-label')
          if(field==='Amount paid')overrides.current.add('cents')
          for(const [key,label] of nutrients) if(field===label)overrides.current.add(key)
        }
      }}
      autoComplete="off"
    >
      <fieldset disabled={disabled}>
        <label>
          Name
          <input
            required
            pattern=".*\S.*"
            title="Enter a food or drink name"
            maxLength={200} // the most the online diary takes for a favourite
            placeholder="e.g. chicken rice, extra egg, $6.80"
            value={draft.name}
            onChange={(event) => {
              if(lookup==='offer'){setLookup('ready');setNotice('')}
              setDraft({ ...draft, name: event.target.value })
            }}
          />
        </label>
        {!editing && !initial.name && <div className="ef-estimate">
          {lookup!=='done' && <button type="button" disabled={!draft.name.trim()} onClick={estimate}>
            <Sparkles size={17}/> {lookup==='offer'?'Ask Bao online':lookup==='searching'?'Looking up…':'Estimate from text'}
          </button>}
          <p role="status">{notice || 'Describe your meal and include the price. Check saved meals first.'}</p>
          {lookup==='done' && draft.source && <p><Source text={draft.source}/></p>}
        </div>}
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
              onClick={() => {overrides.current.add('kind');setDraft({ ...draft, kind: 'food' })}}
            >
              <Soup aria-hidden="true" size={21} /> Food
            </button>
            <button
              type="button"
              aria-pressed={draft.kind === 'drink'}
              onClick={() => {overrides.current.add('kind');setDraft({ ...draft, kind: 'drink' })}}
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
            {draft.source && lookup!=='done' ? <Source text={draft.source}/> : 'Leave unknown values blank.'} Your portion adjusts nutrition and caffeine.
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
                maxLength={300}
                value={draft.source}
                onChange={(event) => {overrides.current.add('source');setDraft({ ...draft, source: event.target.value })}}
              />
            </label>
            <label>
              Notes
              <textarea
                rows={2}
                maxLength={1500}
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
        {error && !onSignIn && <p role="alert">{error}</p>}
        {onSignIn ? (
          <>
            <p role="alert">Your login has ended. Copy any details you need. Signing in will clear this draft.</p>
            <button type="button" className="ef-save" onClick={onSignIn}>Sign in</button>
          </>
        ) : checkRename ? (
          <>
            <p role="status">Keep the nutrition values from {recipeName}?</p>
            <button type="button" disabled={disabled} onClick={clearNutrition}>
              Clear values
            </button>
            <button
              type="button"
              disabled={disabled}
              className="ef-save"
              onClick={() => void persist('save')}
            >
              Keep and save
            </button>
          </>
        ) : confirming ? (
          <>
            <p role="status">Delete this entry from your diary?</p>
            <button type="button" disabled={disabled} onClick={() => setConfirming(false)}>
              Cancel
            </button>
            <button
              type="button"
              className="ef-danger"
              disabled={disabled}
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
                disabled={disabled}
                className="ef-trash"
                onClick={() => setConfirming(true)}
              >
                <Trash2 size={20} aria-hidden="true" />
              </button>
            )}
            <button className="ef-save" type="submit" disabled={disabled}>
              <Check size={21} aria-hidden="true" /> {busy ? 'Saving…' : 'Save entry'}
            </button>
          </>
        )}
      </div>
    </form>
  )
}
