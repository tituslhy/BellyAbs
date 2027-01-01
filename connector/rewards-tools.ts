// Claude's side of the card rewards: which card next, what each gave back, and saving what a card gives.
import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import type { Entry, Feeling } from '../src/diary'
import { cardName, dollars, LONGEST_CARD, monthEnd, monthOf, monthStart, sameName, type Books, type Card } from '../src/money'
import {
  MILE_VALUE, readCardRates, readMileValue, readVersion, rewards, spendKinds, whichCard, withVersion,
  type CardRates, type CardMonth, type Option, type RateVersion, type SpendKind,
} from '../src/rewards'
import { addDue, cardsOf } from './money-tools'
import { fromText, Mistake, type Answer, type Diary } from './tools'

const sgd = (cents: number) => cents / 100
const earned = (units: number, kind: RateVersion['kind']) =>
  kind === 'miles' ? `${units} ${units === 1 ? 'mile' : 'miles'}` : `${dollars(units)} back`

type RatesRow = { details: object; mile_value: number | null; updated_at?: string }
const read = ({ details, mile_value }: RatesRow) =>
  readCardRates({ ...details, ...(mile_value != null && { mileValue: Number(mile_value) }) })

const ratesOf = async ({ owner, ask }: Diary): Promise<CardRates[]> =>
  (await ask<RatesRow[] | null>((db) =>
    db.from('card_rates').select('details,mile_value').eq('user_id', owner).order('id'),
  ))!.map((row) => {
    try {
      return read(row)
    } catch (error) {
      throw new Mistake(`The saved rates can't be read, so no rewards can be worked out. ${(error as Error).message}`)
    }
  })

/** One card's row. rates is left out if what is saved can't be read, so that new rules can replace it. */
async function rowFor({ owner, ask }: Diary, id: string) {
  const row = (await ask<RatesRow[] | null>((db) =>
    db.from('card_rates').select('details,mile_value,updated_at').eq('user_id', owner).eq('id', id),
  ))![0]
  if (!row) return { row, rates: undefined }
  try {
    return { row, rates: read(row) }
  } catch {
    return { row, rates: undefined }
  }
}

/** The books for one month. Medical bills that can't be read are left out, and said to be. */
async function booksFor(diary: Diary, month: string): Promise<{ books: Books; cards: Card[]; medical: boolean }> {
  const from = monthStart(month)
  const to = monthEnd(month)
  await addDue(diary) // as get_money does, so a bill due today is counted whichever is asked first
  const [entries, feelings, expenses, cards] = await Promise.all([
    diary.between('entries', from, to),
    // Everything, because a visit can fall outside the days it bothered them.
    diary.between('feelings', '0001-01-01', '9999-12-31').catch(() => undefined),
    diary.between('expenses', from, to),
    cardsOf(diary),
  ])
  const books = { entries: entries as Entry[], feelings: feelings as Feeling[] | undefined, money: { expenses, bills: [], cards } }
  return { books, cards, medical: !!feelings }
}

const names = (cards: Card[]) => cards.map((card) => card.name)
const cardNamed = (cards: Card[], text: string) => {
  const card = cards.find((c) => !c.removed && sameName(c.name, text))
  if (!card) throw new Mistake('Nothing was changed. No card is called that. Use list_cards to look.')
  return card
}

const shownMonth = (card: CardMonth) => ({
  card: card.card.name,
  type: card.kind,
  rates_as_of: card.asOf,
  purchases_counted: card.count,
  spent_that_counts_sgd: sgd(card.spentCents),
  earned: earned(card.sure, card.kind),
  ...(card.reach !== card.sure && { if_minimum_met: earned(card.reach, card.kind) }),
  ...(card.min && {
    minimum: {
      needed_sgd: sgd(card.min.needed),
      met: card.min.met,
      ...(!card.over && { to_go_sgd: card.min.met ? 0 : sgd(card.min.needed - card.spentCents) }),
    },
  }),
  ...(card.unpriced && { purchases_with_no_price_so_these_are_minimums: card.unpriced }),
  ...(card.caps.length && {
    bonus_caps: card.caps.map(({ name, most, used, waiting }) => ({
      name,
      used: earned(used, card.kind),
      most: earned(most, card.kind),
      ...(waiting && { waiting_on_minimum: earned(waiting, card.kind) }),
    })),
  }),
  ...(card.left.count && { earns_nothing: { purchases: card.left.count, sgd: sgd(card.left.cents) } }),
  ...(card.noShop && { purchases_with_no_shop_noted: card.noShop }),
  ...(card.kind === 'miles' && { mile_value_sgd: card.mileValue }),
})

const shownOption = (option: Option) => ({
  card: option.card.name,
  ...(option.shop && { only_at: option.shop }),
  ...(option.excluded ? { earns_nothing_here: true } : { gets: earned(option.sure.earned, option.kind) }),
  worth_sgd: sgd(option.sure.value),
  ...(option.togo > 0 && {
    if_minimum_met: { gets: earned(option.reach.earned, option.kind), worth_sgd: sgd(option.reach.value), spend_still_needed_sgd: sgd(option.togo) },
  }),
  ...(option.fee > 0 && { foreign_fee_sgd: sgd(option.fee) }),
  ...(option.usedUp.length && { caps_used_up: option.usedUp }),
  ...(option.waitingFull.length && { caps_filled_by_what_waits_on_the_minimum: option.waitingFull }),
  ...(option.releases > 0 && { reaching_the_minimum_also_releases: earned(option.releases, option.kind) }),
  rates_as_of: option.asOf,
})

const ESTIMATE =
  'These are estimates from what has been logged. Banks go by how each shop is registered with them and by the day a purchase posts. Say so, and don’t present them as certain.'

const RULES = `An object: {"asOf": "YYYY-MM-DD" (when the bank's terms were checked), "kind": "cashback" or "miles", "base": rate when no rule fits, "rules": [...], "from": "YYYY-MM" (optional, this month if left out), "minSpendCents": monthly minimum (optional), "caps": {"name": most a month in cents of cashback or in miles} (optional), "exclude": {"merchants": [], "categories": []} (optional), "rounding": {"spend": "nearest" or "down" (to whole dollars), "earn": "nearest" or "down" (to whole cents or miles)} (optional), "fxFee": percent on foreign currency (optional), "notes": text (optional)}. A rate is a percentage for cashback, or miles for each dollar. Each rule is {"name": "...", "match": {"merchants": ["shop words"], "except": [...], "categories": ["food"|"home"|"family"|"transport"|"groceries"|"shopping"|"medical"|"fun"], "online": true or false, "currencies": ["MYR"] or ["FOREIGN"], "minCents": the smallest purchase it fits, 1 or more}, "earn": [{"rate": 1, "cap": "name from caps" (optional), "needsMin": true (optional)}], "for": [kinds of next purchase it is worth mentioning under, from ${Object.keys(spendKinds).join(', ')}]}. The first rule that fits wins. A purchase can earn several parts, such as a base part and a bonus part.`

export function registerRewardTools(server: McpServer, answer: Answer): void {
  const reads = { readOnlyHint: true, openWorldHint: false }
  const card = z.string().trim().min(1).max(LONGEST_CARD).describe('The card’s nickname, from list_cards')

  server.registerTool(
    'which_card',
    {
      title: 'Which card to use next',
      description:
        'Compares the person’s cards for their next purchase of one kind, going by what is logged so far this month. anywhere is best first by what is sure today. at_shops are better rates that only apply at that shop or currency. A card with if_minimum_met earns more only after its monthly minimum: say how much is still needed, and never suggest spending more just to reach it. Without amount_sgd it compares a S$100 purchase. cards_without_rates can’t be compared until set_card_rates.',
      inputSchema: z.strictObject({
        kind: z.enum(Object.keys(spendKinds) as [SpendKind, ...SpendKind[]]).describe(
          Object.entries(spendKinds).map(([id, label]) => `${id} is ${label}`).join(', '),
        ),
        amount_sgd: z.preprocess(fromText, z.number().min(0.01).max(1_000_000)).optional(),
      }),
      annotations: reads,
    },
    answer('which_card', async ({ kind, amount_sgd }, diary) => {
      const today = diary.today.date
      const [rates, { books, medical }] = await Promise.all([ratesOf(diary), booksFor(diary, monthOf(today))])
      const choice = whichCard(books, rates, today, kind, amount_sgd === undefined ? undefined : Math.round(amount_sgd * 100))
      return {
        note: ESTIMATE,
        kind: spendKinds[kind],
        compared_on_sgd: sgd(choice.cents),
        anywhere: choice.anywhere.map(shownOption),
        at_shops: choice.shops.map(shownOption),
        cards_without_rates: names(rewards(books, rates, monthOf(today), today).without),
        ...(!medical && { medical_bills_included: false }),
      }
    }),
  )

  server.registerTool(
    'get_rewards',
    {
      title: 'See what the cards gave back',
      description:
        'Estimated cashback or miles for each card in one calendar month, with progress to minimum spends and bonus caps. Only spending logged with that card’s nickname counts. paid_by_unnamed_card_or_unknown_sgd is money that may have earned something but counts for no card.',
      inputSchema: z.strictObject({
        month: z.string().regex(/^20\d\d-(0[1-9]|1[0-2])$/, 'Use YYYY-MM').optional().describe('This month if left out'),
      }),
      annotations: reads,
    },
    answer('get_rewards', async ({ month: given }, diary) => {
      const today = diary.today.date
      const month = given ?? monthOf(today)
      if (month > monthOf(today)) throw new Mistake(`That month hasn’t happened yet. Today is ${today}.`)
      const [rates, { books, medical }] = await Promise.all([ratesOf(diary), booksFor(diary, month)])
      const found = rewards(books, rates, month, today)
      return {
        note: ESTIMATE,
        month,
        cards: found.cards.map(shownMonth),
        paid_by_unnamed_card_or_unknown_sgd: sgd(found.uncounted),
        cards_without_rates: names(found.without),
        ...(!medical && { medical_bills_included: false }),
      }
    }),
  )

  server.registerTool(
    'get_card_rates',
    {
      title: 'See a card’s saved rates',
      description: 'The rules saved for one card, every version, as set_card_rates takes them. Read this before changing them.',
      inputSchema: z.strictObject({ card }),
      annotations: reads,
    },
    answer('get_card_rates', async ({ card: text }, diary) => {
      const chosen = cardNamed(await cardsOf(diary), text)
      const { row, rates: saved } = await rowFor(diary, chosen.id)
      if (row && !saved) throw new Mistake('What is saved for that card can’t be read. Save its rules again with set_card_rates.')
      return { card: chosen.name, mile_value_sgd: saved?.mileValue ?? MILE_VALUE, versions: saved?.versions ?? [] }
    }),
  )

  server.registerTool(
    'set_card_rates',
    {
      title: 'Save what a card gives back',
      description:
        'Saves a card’s rewards rules, or what a mile is worth to the person. Only use rules they gave you or that you checked on the bank’s own current terms, with their agreement, and never guess a rate, cap or shop. Rules apply from their from month on, so earlier months keep theirs. A version for the same month replaces it. Send the whole set of rules, not only what changed.',
      inputSchema: z.strictObject({
        card,
        rates: z.record(z.string(), z.unknown()).optional().describe(RULES),
        mile_value_sgd: z.preprocess(fromText, z.number().min(0).max(1)).optional().describe(`What one mile is worth in S$. ${MILE_VALUE} until set.`),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    answer('set_card_rates', async ({ card: text, rates, mile_value_sgd }, diary) => {
      if (rates === undefined && mile_value_sgd === undefined) throw new Mistake('Give rates, mile_value_sgd or both.')
      const chosen = cardNamed(await cardsOf(diary), text)
      const id = chosen.id
      let version: RateVersion | undefined
      try {
        if (rates !== undefined) version = readVersion({ from: monthOf(diary.today.date), ...rates })
        if (mile_value_sgd !== undefined) readMileValue(mile_value_sgd)
      } catch (error) {
        throw new Mistake(`Nothing was saved. ${(error as Error).message}`)
      }
      const mile = mile_value_sgd !== undefined && { mile_value: mile_value_sgd }
      // Saved only over what was read, so that a change made meanwhile is read again rather than lost.
      for (let attempt = 0; attempt < 3; attempt++) {
        const { row, rates: saved } = await rowFor(diary, id)
        if (!version) {
          if (!saved) throw new Mistake('Nothing was saved. That card has no rates that can be read, so give them first.')
          // The value of a mile alone never writes the rules back.
          await diary.ask((db) => db.from('card_rates').update(mile as { mile_value: number }).eq('user_id', diary.owner).eq('id', id))
          return answerWith(chosen.name, saved, mile_value_sgd)
        }
        let next: CardRates
        try {
          next = withVersion(saved, id, version)
        } catch (error) {
          throw new Mistake(`Nothing was saved. ${(error as Error).message}`)
        }
        const values = { details: { id, versions: next.versions }, updated_at: new Date().toISOString(), ...mile }
        const written = await diary.ask<unknown[] | null>((db) =>
          row
            ? db.from('card_rates').update(values).eq('user_id', diary.owner).eq('id', id).eq('updated_at', row.updated_at!).select('id')
            : db.from('card_rates').upsert({ user_id: diary.owner, id, ...values }, { onConflict: 'user_id,id', ignoreDuplicates: true }).select('id'),
        )
        if (written?.length) return answerWith(chosen.name, next, mile_value_sgd ?? saved?.mileValue)
      }
      throw new Mistake('The rates changed meanwhile. Nothing was saved. Try again.')
    }),
  )
}

const answerWith = (card: string, { versions }: CardRates, mileValue?: number) => ({
  status: 'saved',
  card,
  mile_value_sgd: mileValue ?? MILE_VALUE,
  versions_from: versions.map((v) => v.from),
})
