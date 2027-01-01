// What the person's cards give back, shared by the app and the Claude connector. The code knows no bank: each
// card's rules are data that only the person's diary holds. Everything here is an estimate from what was logged,
// because banks go by how each shop is registered with them and by the day a purchase posts.
import { categories, monthEnd, monthOf, monthStart, spends, type Books, type Card, type CategoryId, type Spend } from './money'

/** What the next purchase might be. */
export const spendKinds = {
  dining: 'Eating out',
  delivery: 'Food delivery',
  groceries: 'Groceries',
  online: 'Online shopping',
  rides: 'Rides',
  transit: 'Bus & MRT',
  petrol: 'Petrol',
  overseas: 'Overseas',
  other: 'Anything else',
} as const
export type SpendKind = keyof typeof spendKinds

/** S$ a mile is taken to be worth, until the person says otherwise. */
export const MILE_VALUE = 0.015

/** Every condition given must hold. A list holds if any one of its words or codes fits. */
export type Match = {
  merchants?: string[] // whole words in the shop's name
  except?: string[]
  categories?: CategoryId[]
  online?: boolean
  currencies?: string[] // the original currency, such as MYR. FOREIGN is any but S$.
  minCents?: number
}
/** One thing a purchase earns: a percentage for cashback, or miles for each dollar. */
export type Part = { rate: number; cap?: string; needsMin?: boolean }
/** `for` says which kinds of next purchase a shop or currency rule is worth mentioning under. */
export type Rule = { name: string; match: Match; earn: Part[]; for?: SpendKind[] }

export type RateVersion = {
  from: string // the first month these apply, YYYY-MM
  asOf: string // when the bank's terms were last checked
  kind: 'cashback' | 'miles'
  base: number // earned when no rule fits
  rules: Rule[] // the first that fits wins
  minSpendCents?: number // in a calendar month, for the parts that need it
  caps?: Record<string, number> // the most a month gives under each name: cents of cashback, or miles
  exclude?: { merchants?: string[]; categories?: CategoryId[] } // earns nothing, and doesn't count to the minimum
  rounding?: { spend?: 'nearest' | 'down'; earn?: 'nearest' | 'down' } // spend to whole dollars, earnings to whole cents or miles
  fxFee?: number // percent added to a purchase in another currency
  notes?: string
}
/** A bank's change starts a new version, so finished months keep the rates they had. */
export type CardRates = { id: string; versions: RateVersion[]; mileValue?: number }

const MOST_VERSIONS = 24
const MOST_TEXT = 100_000 // of one card's whole history, well inside what the database takes

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function only(value: unknown, keys: string[], what: string): Record<string, unknown> {
  if (!isObject(value)) throw new Error(`${what} must be an object.`)
  const other = Object.keys(value).find((key) => !keys.includes(key))
  if (other !== undefined) throw new Error(`${what} can't have “${other}”. It takes ${keys.join(', ')}.`)
  return value
}
const text = (value: unknown, most: number, what: string): string => {
  if (typeof value !== 'string' || !value.trim() || value.length > most) throw new Error(`${what} needs up to ${most} characters of text.`)
  return value.trim()
}
const number = (value: unknown, least: number, most: number, what: string): number => {
  if (typeof value !== 'number' || !(value >= least && value <= most)) throw new Error(`${what} must be a number from ${least} to ${most}.`)
  return value
}
const whole = (value: unknown, what: string): number => {
  if (!Number.isInteger(number(value, 1, 1e12, what))) throw new Error(`${what} must be a whole number.`)
  return value as number
}
function list<T>(value: unknown, most: number, what: string, read: (item: unknown) => T): T[] {
  if (!Array.isArray(value) || value.length > most) throw new Error(`${what} must be a list of up to ${most}.`)
  return value.map((item) => read(item))
}
function oneOf<T extends string>(value: unknown, known: readonly T[], what: string): T {
  const found = known.find((item) => item === value)
  if (!found) throw new Error(`${what} must be one of ${known.join(', ')}.`)
  return found
}

const merchants = (value: unknown, what: string) => list(value, 60, what, (item) => text(item, 60, 'Each shop in ' + what))
/** Rates are worked in hundredths, so a finer one would be rounded without anyone knowing. */
function rateOf(value: unknown, what: string): number {
  const rate = number(value, 0, 100, what)
  if (Math.abs(rate * 100 - Math.round(rate * 100)) > 1e-6) throw new Error(`${what} can have two decimals at most.`)
  return rate
}
const categoryList = (value: unknown, what: string) =>
  list(value, 12, what, (item) => oneOf(item, Object.keys(categories) as CategoryId[], 'A category'))

function readMatch(value: unknown, what: string): Match {
  const match = only(value, ['merchants', 'except', 'categories', 'online', 'currencies', 'minCents'], what)
  if (match.online !== undefined && typeof match.online !== 'boolean') throw new Error(`${what} online must be true or false.`)
  for (const key of ['merchants', 'categories', 'currencies']) {
    const given = match[key]
    if (Array.isArray(given) && !given.length) throw new Error(`${what} ${key} is empty, so nothing would fit. Leave it out.`)
  }
  const read: Match = {
    ...(match.merchants !== undefined && { merchants: merchants(match.merchants, 'merchants') }),
    ...(match.except !== undefined && { except: merchants(match.except, 'except') }),
    ...(match.categories !== undefined && { categories: categoryList(match.categories, 'categories') }),
    ...(match.online !== undefined && { online: match.online as boolean }),
    ...(match.currencies !== undefined && {
      currencies: list(match.currencies, 20, 'currencies', (code) => {
        if (typeof code !== 'string' || !/^([A-Z]{3}|FOREIGN)$/.test(code)) throw new Error('A currency is three capitals, or FOREIGN.')
        return code
      }),
    }),
    ...(match.minCents !== undefined && { minCents: whole(match.minCents, 'minCents') }),
  }
  // A rule that fits everything would hide the base rate and every rule after it.
  if (!read.merchants?.length && !read.categories?.length && !read.currencies?.length && read.online === undefined)
    throw new Error(`${what} must say what it fits. Use base for everything else.`)
  return read
}

/** One set of rules, checked. The connector, the backup and every read go through here. */
export function readVersion(value: unknown): RateVersion {
  const v = only(value, ['from', 'asOf', 'kind', 'base', 'rules', 'minSpendCents', 'caps', 'exclude', 'rounding', 'fxFee', 'notes'], 'The rates')
  const from = text(v.from, 7, 'from')
  if (!/^20\d\d-(0[1-9]|1[0-2])$/.test(from)) throw new Error('from must be a month, YYYY-MM.')
  const asOf = text(v.asOf, 10, 'asOf')
  const checked = /^\d{4}-\d{2}-\d{2}$/.test(asOf) ? new Date(asOf + 'T00:00:00Z') : undefined
  if (!checked || Number.isNaN(checked.getTime()) || !checked.toISOString().startsWith(asOf)) throw new Error('asOf must be a real date, YYYY-MM-DD.')
  const caps = v.caps === undefined ? undefined : Object.fromEntries(
    Object.entries(only(v.caps, Object.keys(v.caps as object), 'caps')).map(([name, most]) => [text(name, 60, 'A cap name'), whole(most, 'A cap')]),
  )
  const minSpendCents = v.minSpendCents === undefined ? undefined : whole(v.minSpendCents, 'minSpendCents')
  const rules = list(v.rules, 40, 'rules', (item): Rule => {
    const rule = only(item, ['name', 'match', 'earn', 'for'], 'A rule')
    const name = text(rule.name, 60, 'A rule name')
    const earn = list(rule.earn, 4, `${name} earn`, (part): Part => {
      const { rate, cap, needsMin } = only(part, ['rate', 'cap', 'needsMin'], `${name} earn`)
      if (cap !== undefined && !(typeof cap === 'string' && caps && Object.hasOwn(caps, cap)))
        throw new Error(`${name} uses a cap that caps doesn't list.`)
      if (needsMin !== undefined && typeof needsMin !== 'boolean') throw new Error(`${name} needsMin must be true or false.`)
      if (needsMin && !minSpendCents) throw new Error(`${name} needs a minimum, so give minSpendCents.`)
      return { rate: rateOf(rate, 'A rate'), ...(cap !== undefined && { cap: cap as string }), ...(needsMin === true && { needsMin }) }
    })
    return {
      name,
      match: readMatch(rule.match, `${name} match`),
      earn,
      ...(rule.for !== undefined && { for: list(rule.for, 9, 'for', (kind) => oneOf(kind, Object.keys(spendKinds) as SpendKind[], 'for')) }),
    }
  })
  const exclude = v.exclude === undefined ? undefined : only(v.exclude, ['merchants', 'categories'], 'exclude')
  const rounding = v.rounding === undefined ? undefined : only(v.rounding, ['spend', 'earn'], 'rounding')
  return {
    from,
    asOf,
    kind: oneOf(v.kind, ['cashback', 'miles'] as const, 'kind'),
    base: rateOf(v.base, 'base'),
    rules,
    ...(minSpendCents !== undefined && { minSpendCents }),
    ...(caps && { caps }),
    ...(exclude && {
      exclude: {
        ...(exclude.merchants !== undefined && { merchants: merchants(exclude.merchants, 'exclude.merchants') }),
        ...(exclude.categories !== undefined && { categories: categoryList(exclude.categories, 'exclude.categories') }),
      },
    }),
    ...(rounding && {
      rounding: {
        ...(rounding.spend !== undefined && { spend: oneOf(rounding.spend, ['nearest', 'down'] as const, 'rounding.spend') }),
        ...(rounding.earn !== undefined && { earn: oneOf(rounding.earn, ['nearest', 'down'] as const, 'rounding.earn') }),
      },
    }),
    ...(v.fxFee !== undefined && { fxFee: number(v.fxFee, 0, 10, 'fxFee') }),
    ...(v.notes !== undefined && { notes: text(v.notes, 2000, 'notes') }),
  }
}

export const readMileValue = (value: unknown): number => number(value, 0, 1, 'The value of a mile, in S$,')

export function readCardRates(value: unknown): CardRates {
  const { id, versions, mileValue } = only(value, ['id', 'versions', 'mileValue'], 'A card’s rates')
  if (typeof id !== 'string' || !/^[\w-]{1,80}$/.test(id)) throw new Error('A card’s rates need the card’s ID.')
  const read = list(versions, MOST_VERSIONS, 'versions', readVersion).sort((a, b) => a.from.localeCompare(b.from))
  if (!read.length || new Set(read.map((v) => v.from)).size !== read.length) throw new Error('Each version needs its own month.')
  return { id, versions: read, ...(mileValue != null && { mileValue: readMileValue(mileValue) }) }
}

/** The rates with this version in them, in place of any from the same month. The oldest go if there are too many. */
export function withVersion(rates: CardRates | undefined, id: string, version: RateVersion): CardRates {
  const versions = [...(rates?.versions ?? []).filter((v) => v.from !== version.from), version]
  versions.sort((a, b) => a.from.localeCompare(b.from))
  const kept = versions.slice(-MOST_VERSIONS)
  while (kept.length > 1 && JSON.stringify(kept).length > MOST_TEXT) kept.shift()
  if (JSON.stringify(kept).length > MOST_TEXT) throw new Error('These rules are too long to save. Use shorter lists and notes.')
  return { ...rates, id, versions: kept }
}

/** The rates that apply in a month. Months before the first are worked out with the first. */
export const versionFor = ({ versions }: CardRates, month: string): RateVersion =>
  versions.filter((v) => v.from <= month).at(-1) ?? versions[0]

/** What is bought, as far as the rules care. A spend is one, and so is a purchase being thought about. */
export type Purchase = {
  name: string
  category?: CategoryId
  cents: number
  merchant?: string | null
  currency?: string | null
  online?: boolean | null
}

const words = (value: string) => ` ${value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `
/** Whole words only, so CAB isn't found in Cabbage. */
const mentions = (value: string | null | undefined, shops: string[] = []) => {
  if (!value) return false
  const said = words(value)
  return shops.some((shop) => words(shop).trim() !== '' && said.includes(words(shop)))
}

/** A meal's name is the dish, so it is never read as a shop. Any other name may say where the money went. */
const nameOf = (p: Purchase) => (p.category === 'food' ? '' : p.name)
const shopOf = (p: Purchase) => p.merchant || nameOf(p)

const excluded = (p: Purchase, { exclude }: RateVersion) =>
  !!exclude &&
  (!!(p.category && exclude.categories?.includes(p.category)) || mentions(p.merchant, exclude.merchants) || mentions(nameOf(p), exclude.merchants))

function fits(p: Purchase, { merchants: shops, except, categories: kinds, online, currencies, minCents }: Match): boolean {
  if (shops && !mentions(shopOf(p), shops)) return false
  if (except && mentions(shopOf(p), except)) return false
  if (kinds && !(p.category && kinds.includes(p.category))) return false
  // Not noted counts as in person.
  if (online !== undefined && (p.online ?? false) !== online) return false
  if (currencies && !(p.currency && (currencies.includes(p.currency) || currencies.includes('FOREIGN')))) return false
  return minCents === undefined || p.cents >= minCents
}

const ruleFor = (p: Purchase, version: RateVersion) => version.rules.find((rule) => fits(p, rule.match))

/** Cents of cashback, or miles, for one part of one purchase. Worked in whole numbers, as the banks round. */
function earns(cents: number, rate: number, { rounding }: RateVersion): number {
  const spend = rounding?.spend === 'nearest' ? Math.floor((cents + 50) / 100) * 100
    : rounding?.spend === 'down' ? Math.floor(cents / 100) * 100
    : cents
  const raw = spend * Math.round(rate * 100)
  return Math.floor((raw + (rounding?.earn === 'down' ? 0 : 5000)) / 10_000)
}

const partsFor = (p: Purchase, version: RateVersion): Part[] =>
  excluded(p, version) ? [] : (ruleFor(p, version)?.earn ?? [{ rate: version.base }])

/** Earnings added up: those with no cap together, and each cap's own. */
type Pot = { free: number; capped: Map<string, number> }
const pot = (): Pot => ({ free: 0, capped: new Map() })
function put(into: Pot, { cap }: Part, amount: number) {
  if (cap === undefined) into.free += amount
  else into.capped.set(cap, (into.capped.get(cap) ?? 0) + amount)
}
const within = ({ caps }: RateVersion, cap: string, amount: number) => Math.min(amount, caps?.[cap] ?? amount)
const totalOf = (version: RateVersion, { free, capped }: Pot) =>
  [...capped].reduce((sum, [cap, amount]) => sum + within(version, cap, amount), free)

export type CapUse = { name: string; most: number; used: number; waiting: number } // waiting on the minimum

export type CardMonth = {
  card: Card
  month: string
  kind: RateVersion['kind']
  asOf: string
  mileValue: number
  count: number
  spentCents: number // what counts, including towards the minimum
  left: { count: number; cents: number } // excluded by the card
  sure: number // earned on what is logged, in cents or miles
  reach: number // the same, if the minimum is met by the end of the month
  min: { needed: number; met: boolean } | null
  caps: CapUse[]
  noShop: number // purchases with no shop noted, where a shop could earn more
  over: boolean // the month has ended, so nothing is waiting any more
  unpriced: number // paid with this card but no price noted, so the figures are at least these
}

function cardMonth(card: Card, rates: CardRates, month: string, paid: Spend[], over: boolean, unpriced: number): CardMonth {
  const version = versionFor(rates, month)
  const eligible = paid.filter((s) => !excluded(s, version))
  const spentCents = eligible.reduce((sum, s) => sum + s.cents, 0)
  const needed = version.minSpendCents
  const met = needed === undefined || spentCents >= needed
  const sure = pot()
  const reach = pot()
  for (const spend of eligible) {
    for (const part of partsFor(spend, version)) {
      const amount = earns(spend.cents, part.rate, version)
      put(reach, part, amount)
      if (met || !part.needsMin) put(sure, part, amount)
    }
  }
  const shopsMatter = version.rules.some((rule) => rule.match.merchants)
  return {
    card,
    month,
    kind: version.kind,
    asOf: version.asOf,
    mileValue: rates.mileValue ?? MILE_VALUE,
    count: eligible.length,
    spentCents,
    left: {
      count: paid.length - eligible.length,
      cents: paid.reduce((sum, s) => sum + s.cents, 0) - spentCents,
    },
    sure: totalOf(version, sure),
    reach: totalOf(version, over ? sure : reach),
    min: needed === undefined ? null : { needed, met },
    caps: Object.entries(version.caps ?? {}).map(([name, most]) => {
      const used = within(version, name, sure.capped.get(name) ?? 0)
      return { name, most, used, waiting: over ? 0 : within(version, name, reach.capped.get(name) ?? 0) - used }
    }),
    noShop: shopsMatter ? eligible.filter((s) => !s.merchant).length : 0,
    over,
    unpriced,
  }
}

const inUse = (cards: Card[]) => cards.filter((card) => !card.removed).sort((a, b) => a.name.localeCompare(b.name))

export type Rewards = {
  month: string
  cards: CardMonth[] // the ones with rates
  without: Card[] // cards in use that have none
  uncounted: number // cents paid by a card that wasn't named, or with nothing noted
}

/** What each card gave back in a month, counting what is logged up to today. */
export function rewards(books: Books, rates: CardRates[], month: string, today: string): Rewards {
  const end = monthEnd(month) < today ? monthEnd(month) : today
  const inside = spends(books).filter((s) => monthStart(month) <= s.date && s.date <= end)
  const own = books.money?.cards ?? []
  const cards: CardMonth[] = []
  for (const card of [...own].sort((a, b) => a.name.localeCompare(b.name))) {
    const set = rates.find((r) => r.id === card.id)
    const paid = inside.filter((s) => s.method === 'card:' + card.id)
    const unpriced = [...books.entries, ...(books.feelings ?? []), ...(books.money?.expenses ?? [])].filter(
      (r) => r.method === 'card:' + card.id && r.cents == null && monthStart(month) <= r.date && r.date <= end,
    ).length
    // A removed card stays in the months it paid for.
    if (set && (paid.length || unpriced || !card.removed))
      cards.push(cardMonth(card, set, month, paid, month < monthOf(today), unpriced))
  }
  return {
    month,
    cards,
    without: inUse(own).filter((card) => !rates.some((r) => r.id === card.id)),
    uncounted: inside.filter((s) => s.method === null || s.method === 'card').reduce((sum, s) => sum + s.cents, 0),
  }
}

export type Gain = { earned: number; value: number } // value is in cents, after any foreign fee
export type Option = {
  card: Card
  kind: RateVersion['kind']
  asOf: string
  shop?: string // the rule's name, when it only applies there
  sure: Gain
  reach: Gain // if the month's minimum is met
  togo: number // cents still to spend to reach it, or 0
  fee: number // cents of foreign fee
  excluded: boolean
  usedUp: string[] // caps that have no more to give
  waitingFull: string[] // caps already filled by what is waiting on the minimum
  releases: number // waiting from earlier purchases that this one would set free, by reaching the minimum
}

const typical: Record<SpendKind, Partial<Purchase>> = {
  dining: { category: 'food', online: false },
  delivery: { category: 'food', online: true },
  groceries: { category: 'groceries', online: false },
  online: { category: 'shopping', online: true },
  rides: { category: 'transport', online: true },
  transit: { category: 'transport', online: false, merchant: 'BUS/MRT' },
  petrol: { category: 'transport', online: false },
  overseas: { category: 'shopping', online: false, currency: 'XXX' },
  other: { online: false },
}

/** A purchase of this kind that a shop or currency rule would see as its own. */
function atShop(plain: Purchase, { match }: Rule): Purchase {
  const currency = match.currencies?.find((code) => code !== 'FOREIGN')
  const category = match.categories && !(plain.category && match.categories.includes(plain.category)) ? match.categories[0] : plain.category
  return {
    ...plain,
    category,
    ...(match.merchants && { merchant: match.merchants[0] }),
    ...(currency && { currency }),
    ...(match.online !== undefined && { online: match.online }),
  }
}

function option(card: Card, rates: CardRates, now: CardMonth, p: Purchase, amountGiven: boolean, shop?: string): Option {
  const version = versionFor(rates, now.month)
  const parts = partsFor(p, version)
  const needed = now.min?.needed ?? 0
  // A purchase of a stated size may be the one that reaches the minimum.
  const met = !now.min || now.min.met || (amountGiven && !excluded(p, version) && now.spentCents + p.cents >= needed)
  const fee = p.currency ? Math.round((p.cents * (version.fxFee ?? 0)) / 100) : 0
  const usedUp = new Set<string>()
  const waitingFull = new Set<string>()
  // A purchase that reaches the minimum also sets free what earlier ones had waiting.
  const releases = now.min && !now.min.met && met ? now.reach - now.sure : 0
  const gain = (counted: (part: Part) => boolean, used: (cap: CapUse) => number, freed = 0): Gain => {
    let earned = 0
    const taken = new Map<string, number>() // by this purchase itself, when two parts share a cap
    for (const part of parts.filter(counted)) {
      let amount = earns(p.cents, part.rate, version)
      const cap = part.cap === undefined ? undefined : now.caps.find((c) => c.name === part.cap)
      if (cap) {
        const mine = taken.get(cap.name) ?? 0
        const room = Math.max(0, cap.most - used(cap) - mine)
        if (!room) (cap.used >= cap.most || mine ? usedUp : waitingFull).add(cap.name)
        amount = Math.min(amount, room)
        taken.set(cap.name, mine + amount)
      }
      earned += amount
    }
    const all = earned + freed
    const worth = version.kind === 'miles' ? Math.round(all * (rates.mileValue ?? MILE_VALUE) * 100) : all
    return { earned, value: worth - fee }
  }
  const everything = (cap: CapUse) => cap.used + cap.waiting
  const sure = gain((part) => met || !part.needsMin, met ? everything : (cap) => cap.used, releases)
  const reach = gain(() => true, everything)
  return {
    card,
    kind: version.kind,
    asOf: version.asOf,
    ...(shop && { shop }),
    sure,
    reach,
    togo: met || !parts.some((part) => part.needsMin) ? 0 : needed - now.spentCents,
    fee,
    excluded: excluded(p, version),
    usedUp: [...usedUp],
    waitingFull: [...waitingFull].filter((name) => !usedUp.has(name)),
    releases,
  }
}

export const TYPICAL_CENTS = 10_000

export type Choice = {
  kind: SpendKind
  cents: number
  anywhere: Option[] // best first, by what is sure
  shops: Option[] // better, but only at a named shop or in a named currency
}

/** Which card to use next, going by this month so far. With no amount, it compares a S$100 purchase. */
export function whichCard(books: Books, rates: CardRates[], today: string, kind: SpendKind, amount?: number): Choice {
  const cents = amount ?? TYPICAL_CENTS
  const plain: Purchase = { name: '', cents, ...typical[kind] }
  const month = rewards(books, rates, monthOf(today), today)
  const anywhere: Option[] = []
  const shops: Option[] = []
  for (const now of month.cards) {
    if (now.card.removed) continue
    const own = rates.find((r) => r.id === now.card.id)!
    anywhere.push(option(now.card, own, now, plain, amount !== undefined))
    const version = versionFor(own, now.month)
    for (const rule of version.rules) {
      if (!rule.for?.includes(kind) || !(rule.match.merchants || rule.match.currencies)) continue
      const there = atShop(plain, rule)
      // An earlier rule may catch the purchase first, and then this one never applies.
      if (ruleFor(there, version) !== rule) continue
      const found = option(now.card, own, now, there, amount !== undefined, rule.name)
      shops.push(found)
    }
  }
  // Worth listing only if it beats the best there is anywhere.
  const top = (of: (o: Option) => number) => Math.max(0, ...anywhere.map((option) => of(option)))
  const beats = (o: Option) => o.sure.value > top((a) => a.sure.value) || o.reach.value > top((a) => a.reach.value)
  const best = (a: Option, b: Option) => b.sure.value - a.sure.value || b.reach.value - a.reach.value || a.card.name.localeCompare(b.card.name)
  return { kind, cents, anywhere: anywhere.sort(best), shops: shops.filter(beats).sort(best) }
}
