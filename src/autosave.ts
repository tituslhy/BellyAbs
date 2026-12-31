export type SaveState = 'saving' | 'saved' | 'failed'

/** Saves the latest value a moment after the last change. Saves run one at a time, so an older one can't land last. */
export function autosave<T>(save: (value: T) => Promise<void>, report: (state: SaveState) => void, wait = 600) {
  let next: { value: T } | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let running: Promise<void> = Promise.resolve()

  /** Saves what is waiting now, such as when the person leaves the page. */
  function flush(): Promise<void> {
    clearTimeout(timer)
    if (!next) return running
    const { value } = next
    next = undefined
    report('saving')
    running = running
      .then(() => save(value))
      .then(() => 'saved' as const, () => 'failed' as const)
      .then((state) => {
        if (!next) report(state)
      })
    return running
  }
  return {
    change(value: T) {
      next = { value }
      clearTimeout(timer)
      timer = setTimeout(() => void flush(), wait)
    },
    flush,
  }
}
