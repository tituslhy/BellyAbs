import { useState, type FormEvent } from 'react'
import { version } from '../package.json'
import type { SignInResult } from './cloud'
import { signIn } from './store'

const messages: Record<Exclude<SignInResult, 'ok'>, string> = {
  wrong: 'That email or password didn’t match. Please try again.',
  offline: 'Can’t reach your online diary. Check your connection, then try again.',
  wait: 'Too many tries. Wait a little, then try again.',
  error: 'Something went wrong. Please try signing in again.',
}

export function SignIn({ onSuccess }: { onSuccess: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const data = new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    try {
      const result = await signIn(String(data.get('email')), String(data.get('password')))
      if (result === 'ok') onSuccess()
      else setError(messages[result])
    } catch {
      setError(messages.error)
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="welcome">
      <section className="panel">
        <img src="/dumplings-family.webp" alt="Studio portrait of Bao, Dr. Siew Mai, Har Kow and Coach Cheong Fun" />
        <h1 className="brand">BellyAbs</h1>
        <small className="version">v{version}</small>
        <p>Welcome back! Sign in to your food diary.</p>
        <form onSubmit={submit}>
          <label>
            Email
            <input name="email" type="email" autoComplete="username" autoCapitalize="none" required />
          </label>
          <label>
            Password
            <input name="password" type="password" autoComplete="current-password" required />
          </label>
          {error && <p role="alert">{error}</p>}
          <button className="primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        </form>
      </section>
    </main>
  )
}
