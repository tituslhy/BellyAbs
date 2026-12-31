const outfits = [
  [5, 'bao-morning'],
  [11, 'bao'],
  [14, 'bao-afternoon'],
  [18, 'bao-dinner'],
  [22, 'bao-night'],
] as const

/** The picture of Bao for the time of day in Singapore. */
export function baoPicture(now: Date): string {
  const hour = (now.getUTCHours() + 8) % 24 // Singapore has no daylight saving.
  const [, name] = outfits.filter(([from]) => hour >= from).at(-1) ?? [0, 'bao-night']
  return `/${name}.webp`
}
