import type { Entry } from './diary'

const menuSource = 'Halal Crowd · Singapore menu estimate https://halalcrowd.sg/menus/kfc/'
const combos = [
  { match: /^(?:kfc )?doom (?:chicken )?(?:2|two) (?:pieces?|pcs?)(?: chicken)?(?: meal)?$/, name: 'KFC Doom Chicken 2 pcs Meal', kcal: 970 },
  { match: /^(?:kfc )?doom burger(?: meal)$/, name: 'KFC Doom Burger Meal', kcal: 1030 },
]

export function parseDescription(input: string) {
  const prices = [...input.matchAll(/(?:s?\$|\bsgd)\s*(\d+(?:,\d{3})*(?:\.\d{1,2})?)(?![\d.]|,\d)/gi)]
  const price = prices.length===1 ? prices[0] : undefined
  const name = (price ? input.replace(price[0], '') : input)
    .replace(/^\s*(?:i had|i ate|had|ate)\s+(?:a |the )?/i,'')
    .replace(/(?:\b(?:paid|cost|for|at)\s*)?[\s,.!;–-]+$/i,'')
    .trim()
  return { name, cents: price ? Math.round(Number(price[1].replaceAll(',',''))*100) : null }
}

export function localMatch(name:string, recipes:Entry[]): Partial<Entry> | undefined {
  const key = name.toLowerCase().replace(/(\d)(pcs?|pieces?)/g,'$1 $2').replace(/[-\s]+/g,' ')
  const recipe = recipes.find(r=>r.name.toLowerCase()===name.toLowerCase())
  if(recipe) return recipe
  const combo = combos.find(c=>c.match.test(key))
  if(combo) return { name:combo.name, kind:'food', kcal:combo.kcal, source:menuSource }
}

export async function searchMeal(description:string, signal:AbortSignal):Promise<Partial<Entry>> {
  const response = await fetch('/api/estimate',{
    method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({description}), signal
  })
  if(!response.ok) throw new Error([404,405,503].includes(response.status)?'Cloud lookup is off. You can fill in the values below.':'Couldn’t estimate this meal. Try again or enter the values below.')
  return response.json()
}
