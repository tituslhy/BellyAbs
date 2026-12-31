import { useEffect, useState } from 'react'
import { Bell } from 'lucide-react'
import { MEALS, timesFor, type Meal, type MealTimes, type ReminderState, type SwitchResult } from './reminders'
import { reminders } from './store'
import { displayTime } from './summary'

const notes: Record<Exclude<SwitchResult, 'ok'> | 'install' | 'unsupported', string> = {
  denied: 'Notifications are blocked for BellyAbs. Allow them in this device’s settings, then try again.',
  offline: 'Can’t reach your online diary. Try again once you’re connected.',
  error: 'That didn’t work. Please try again.',
  install: 'On an iPhone or iPad, add BellyAbs to your Home Screen first, then open it from there.',
  unsupported: 'This browser can’t show notifications.',
}

const names: Record<Meal, string> = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner' }

/** When the nudge for a meal at this time goes out. */
const nudge = (time: string) => displayTime(String(Number(time.slice(0, 2)) + 2).padStart(2, '0') + time.slice(2))

export function ReminderSettings({ viewOnly }: { viewOnly: boolean }) {
  const [state, setState] = useState<ReminderState>()
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  useEffect(() => {
    let current = true
    void reminders.state().then((now) => current && setState(now))
    return () => {
      current = false
    }
  }, [viewOnly])

  // Nothing to offer until the sender has been set up.
  if (!state || state.status === 'unready') return null
  const { status, times } = state
  const on = status === 'on'
  const blocked = status === 'install' || status === 'unsupported' ? notes[status] : ''

  async function run(work: () => Promise<SwitchResult>, next: ReminderState) {
    setBusy(true)
    setNote('')
    const result = await work()
    if (result === 'ok') setState(next)
    else setNote(notes[result])
    setBusy(false)
  }
  const toggle = () =>
    on
      ? run(async () => { await reminders.off(); return 'ok' }, { status: 'off', times })
      : run(() => reminders.on(times), { status: 'on', times })
  const choose = (meal: Meal, time: string) => {
    const next: MealTimes = { ...times, [meal]: time || null }
    return run(() => reminders.change(next), { status, times: next })
  }

  return (
    <>
      <h3>
        <Bell size={18} /> Meal reminders
      </h3>
      <p>Bao gives you a nudge 2 hours after a meal time if you haven’t logged it.</p>
      <label className="quiet">
        <input
          type="checkbox"
          checked={on}
          disabled={viewOnly || busy || !!blocked || status === 'offline'}
          onChange={() => void toggle()}
        />
        Remind me on this device
      </label>
      {on && (
        <div className="meal-times">
          {MEALS.map((meal) => (
            <label key={meal}>
              {names[meal]}
              <select
                aria-label={names[meal]}
                value={times[meal] ?? ''}
                disabled={viewOnly || busy}
                onChange={(event) => void choose(meal, event.target.value)}
              >
                <option value="">No reminder</option>
                {timesFor(meal).map((time) => (
                  <option value={time} key={time}>
                    {displayTime(time)}, nudge at {nudge(time)}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      )}
      {(note || blocked) && <p role="status">{note || blocked}</p>}
    </>
  )
}
