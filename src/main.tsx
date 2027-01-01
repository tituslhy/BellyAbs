import { createClient } from '@supabase/supabase-js'
import { createRoot } from 'react-dom/client'
import '@fontsource/fredoka/latin-600.css'
import './styles.css'
import './feelings.css'
import './clinic.css'
import './home.css'
import { App } from './App'
import { createCloud, SESSION_KEY, steadyFetch } from './cloud'
import { useCloud } from './store'

// Filled in by the build. The key is meant to be public: the database rules do the guarding.
declare const BELLYABS_SUPABASE_URL: string
declare const BELLYABS_SUPABASE_PUBLISHABLE_KEY: string

useCloud(
  createCloud(
    createClient(BELLYABS_SUPABASE_URL, BELLYABS_SUPABASE_PUBLISHABLE_KEY, {
      auth: { storage: localStorage, storageKey: SESSION_KEY, detectSessionInUrl: false },
      db: { retry: false },
      global: { fetch: steadyFetch((input, init) => fetch(input, init)) },
    }),
    localStorage,
  ),
)
// Tells the style sheet whether the last thing used was a tap or a key.
addEventListener('pointerdown', () => { document.documentElement.dataset.touched = '' }, true)
addEventListener('keydown', () => { delete document.documentElement.dataset.touched }, true)
createRoot(document.getElementById('root')!).render(<App />)
