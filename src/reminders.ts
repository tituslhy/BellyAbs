// Switches Bao's meal reminders on and off for this device. supabase/functions/reminders sends them.
import { OfflineError, type Cloud } from './cloud'

export const MEALS = ['breakfast', 'lunch', 'dinner'] as const
export type Meal = (typeof MEALS)[number]
/** The usual time of each meal, as HH:MM in Singapore. Null means no reminder. */
export type MealTimes = Record<Meal, string | null>
export const usualTimes: MealTimes = { breakfast: '08:00', lunch: '13:00', dinner: '19:00' }

/** The times the database accepts, on the half hour. */
export function timesFor(meal: Meal): string[] {
  const first = { breakfast: 6, lunch: 11, dinner: 17 }[meal]
  return Array.from({ length: 8 }, (_, i) => `${String(first + Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`)
}

/** 'install': iPhones only allow this from the Home Screen. 'unready': the sender isn't set up. */
export type ReminderState = {
  status: 'on' | 'off' | 'install' | 'unsupported' | 'unready' | 'offline'
  times: MealTimes
}
/** Where to send a notification, and what to seal its words with. */
export type PushDevice = { endpoint: string; p256dh: string | null; auth: string | null }
export type SwitchResult = 'ok' | 'denied' | 'offline' | 'error'

type Browser = {
  navigator?: Partial<Pick<Navigator, 'userAgent' | 'platform' | 'maxTouchPoints' | 'serviceWorker'>>
  PushManager?: unknown
  Notification?: Pick<typeof Notification, 'requestPermission'>
}

function deviceFrom(subscription: PushSubscription): PushDevice {
  const { p256dh, auth } = subscription.toJSON().keys ?? {}
  return { endpoint: subscription.endpoint, p256dh: p256dh ?? null, auth: auth ?? null }
}

export class Reminders {
  private key = ''
  constructor(
    private readonly cloud: Pick<Cloud, 'readReminders' | 'saveReminders' | 'dropReminders'>,
    private readonly browser: Browser = globalThis,
  ) {}

  private support(): 'ok' | 'install' | 'unsupported' {
    const { navigator, PushManager, Notification } = this.browser
    if (navigator?.serviceWorker && PushManager && Notification) return 'ok'
    // An iPad says it is a Mac, but no Mac has a touch screen.
    const tablet = navigator?.platform === 'MacIntel' && (navigator.maxTouchPoints ?? 0) > 1
    return tablet || /iPhone|iPad/.test(navigator?.userAgent ?? '') ? 'install' : 'unsupported'
  }

  private async subscription() {
    const worker = await this.browser.navigator?.serviceWorker?.getRegistration()
    return (await worker?.pushManager?.getSubscription()) ?? undefined
  }

  async state(): Promise<ReminderState> {
    const support = this.support()
    if (support !== 'ok') return { status: support, times: usualTimes }
    try {
      const [here, { key, endpoint, sealed, times = usualTimes }] = await Promise.all([this.subscription(), this.cloud.readReminders()])
      this.key = key
      if (!key) return { status: 'unready', times }
      if (here?.endpoint !== endpoint || !here) return { status: 'off', times }
      // Switched on before words could be sealed. If this fails, Bao's own lines still arrive.
      if (!sealed) await this.cloud.saveReminders(deviceFrom(here), times).catch(() => {})
      return { status: 'on', times }
    } catch (error) {
      return { status: error instanceof OfflineError ? 'offline' : 'unready', times: usualTimes }
    }
  }

  /** Call it straight from a tap, because iPhones only let you ask then. The newest device gets the reminders. */
  async on(times: MealTimes): Promise<SwitchResult> {
    try {
      if ((await this.browser.Notification!.requestPermission()) !== 'granted') return 'denied'
      const worker = await this.browser.navigator!.serviceWorker!.ready
      await this.forget() // an old subscription may have been made with another key
      const here = await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: this.key })
      await this.cloud.saveReminders(deviceFrom(here), times)
      await worker
        .showNotification('Bao', { body: 'Reminders are on. They look like this.', icon: '/icon-192.png', tag: 'meal' })
        .catch(() => {})
      return 'ok'
    } catch (error) {
      await this.forget()
      return error instanceof OfflineError ? 'offline' : 'error'
    }
  }

  async change(times: MealTimes): Promise<SwitchResult> {
    try {
      const here = await this.subscription()
      if (!here) return 'error'
      await this.cloud.saveReminders(deviceFrom(here), times)
      return 'ok'
    } catch (error) {
      return error instanceof OfflineError ? 'offline' : 'error'
    }
  }

  /** Works without internet too: this device stops listening, and the sender drops an address that nobody answers. */
  async off(): Promise<void> {
    const here = await this.subscription().catch(() => undefined)
    if (!here) return
    await this.forget()
    await this.cloud.dropReminders(here.endpoint).catch(() => {})
  }

  private async forget(): Promise<void> {
    await this.subscription()
      .then((here) => here?.unsubscribe())
      .catch(() => {})
  }
}
