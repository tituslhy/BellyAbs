import { useState } from 'react'

/** A friend shakes when touched, every time. The class comes off when the shake ends, ready for the next. */
export function useShake() {
  const [shaking, setShaking] = useState(false)
  return {
    className: shaking ? 'shaking' : undefined,
    shake: () => setShaking(true),
    settle: () => setShaking(false),
  }
}
