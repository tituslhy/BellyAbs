import { Check, Trash2 } from 'lucide-react'
import type { ReactNode } from 'react'
import { BillGone, OfflineError } from './cloud'

/** What to tell the person when a form couldn't save or delete. */
export function saveProblem(reason: unknown, action: 'save' | 'delete'): string {
  if (reason instanceof OfflineError) {
    const retry = action === 'save' ? 'It’s safe to save again.' : 'It’s safe to try deleting again.'
    return `Can’t reach your online diary. Your changes are still here. ${retry}`
  }
  if (reason instanceof BillGone) return 'This regular bill has already been stopped, so nothing was saved.'
  return `Couldn’t ${action} this entry online. Your changes are still here. Please try again.`
}

/** The bar with Save and Delete at the bottom of both forms. */
export function FormFooter({ error, editing, disabled, busy, confirming, confirm, remove, onSignIn, question }: {
  error: string
  editing: boolean
  disabled: boolean
  busy: boolean
  confirming: boolean
  confirm: (open: boolean) => void
  remove: () => void
  onSignIn?: () => void // the login has ended, so this is all that is left to do
  question?: ReactNode // something to settle before saving
}) {
  return (
    <div className="ef-footer" key={question ? 'question' : confirming ? 'delete' : 'save'}>
      {error && !onSignIn && <p role="alert">{error}</p>}
      {onSignIn ? (
        <>
          <p role="alert">Your login has ended. Copy any details you need. Signing in will clear this draft.</p>
          <button type="button" className="ef-save" onClick={onSignIn}>Sign in</button>
        </>
      ) : question ? question : confirming ? (
        <>
          <p role="status">Delete this entry from your diary?</p>
          <button type="button" disabled={disabled} onClick={() => confirm(false)}>
            Cancel
          </button>
          <button type="button" className="ef-danger" disabled={disabled} onClick={remove}>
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
              onClick={() => confirm(true)}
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
  )
}
