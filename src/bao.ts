const outfits = [
  [5, 'bao-morning'],
  [11, 'bao'],
  [14, 'bao-afternoon'],
  [18, 'bao-dinner'],
  [22, 'bao-night'],
] as const

/** The picture of Bao for the time of day in Singapore. He is poorly along with the person, whatever the hour. */
export function baoPicture(now: Date, poorly = false): string {
  if (poorly) return '/bao-unwell.webp'
  const hour = (now.getUTCHours() + 8) % 24 // Singapore has no daylight saving.
  const [, name] = outfits.filter(([from]) => hour >= from).at(-1) ?? [0, 'bao-night']
  return `/${name}.webp`
}
