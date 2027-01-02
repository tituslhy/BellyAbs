const outfits = [
  [5, 'bao-morning'],
  [11, 'bao'],
  [14, 'bao-afternoon'],
  [18, 'bao-dinner'],
  [22, 'bao-night'],
] as const

/** What is worn at this hour in Singapore, from outfits listed by the hour each begins. The last runs past midnight. */
export function dressedAt<T extends string>(wardrobe: ReadonlyArray<readonly [from: number, name: T]>, now: Date): T {
  const hour = (now.getUTCHours() + 8) % 24 // Singapore has no daylight saving.
  return (wardrobe.filter(([from]) => hour >= from).at(-1) ?? wardrobe.at(-1)!)[1]
}

/** The picture of Bao for the time of day in Singapore. He is poorly along with the person, whatever the hour. */
export function baoPicture(now: Date, poorly = false): string {
  if (poorly) return '/bao-unwell.webp'
  return `/${dressedAt(outfits, now)}.webp`
}
