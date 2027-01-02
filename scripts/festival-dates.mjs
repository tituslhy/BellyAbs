// Writes one year's moving festival dates into src/festival-dates.json, from Singapore's official lists.
//   node scripts/festival-dates.mjs <year> [address of MOE's "school terms and holidays" release for that year]
import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'

const momPage = 'https://www.mom.gov.sg/employment-practices/public-holidays'
const moving = {
  'hari-raya-puasa': 'Hari Raya Puasa',
  'good-friday': 'Good Friday',
  'hari-raya-haji': 'Hari Raya Haji',
  'vesak-day': 'Vesak Day',
  deepavali: 'Deepavali',
}
const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const iso = (year, month, day) => `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`

// Chinese New Year is listed as its two days. The picture shows on those and on the eve, the day before.
function chineseNewYear(page, year) {
  const row = new RegExp(String.raw`Chinese New Year\s*<span class="text-date-mobile">\s*(\d{1,2}) (\w+) ${year} - (\d{1,2}) (\w+) ${year},`).exec(page)
  if (!row) return undefined
  const [first, second] = [[row[1], row[2]], [row[3], row[4]]].map(([day, month]) => iso(year, months.indexOf(month) + 1, day))
  const eve = new Date(Date.parse(first) - 86_400_000).toISOString().slice(0, 10)
  return [eve, first, second]
}

/** The public holidays that move, from the Ministry of Manpower's page. Undefined until it lists them all. */
export function fromMom(page, year) {
  const days = chineseNewYear(page, year)
  if (!days) return undefined
  const found = { 'chinese-new-year': days }
  for (const [id, name] of Object.entries(moving)) {
    const row = new RegExp(String.raw`${name}\s*<span class="text-date-mobile">\s*(\d{1,2}) (\w+) ${year},`, 'g')
    const dates = [...page.matchAll(row)].map(([, day, month]) => iso(year, months.indexOf(month) + 1, day))
    if (!dates.length) return undefined
    found[id] = dates
  }
  return found
}

/** Children's Day, a school holiday and so not on that page, from the Ministry of Education's release. */
export function fromMoe(page, year) {
  const words = page.replace(/<[^<>]+>/g, ' ').replace(/&#39;|&rsquo;|’/g, "'").replace(/\s+/g, ' ')
  if (!new RegExp(`school holidays and public holidays for ${year}`, 'i').test(words)) return undefined
  const day = /Children's Day(?: \([^)]*\))? (?:Fri )?(\d{1,2}) Oct/.exec(words)?.[1]
  return day && iso(year, 10, day)
}

async function read(address) {
  const response = await fetch(address, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(30_000) })
  if (!response.ok) throw new Error(`${address} answered ${response.status}`)
  return response.text()
}

async function main(year, moe) {
  if (!/^20\d\d$/.test(year ?? '')) throw new Error('Give the year, such as 2028')
  const dates = fromMom(await read(momPage), year)
  if (!dates) throw new Error(`The Ministry of Manpower hasn’t published ${year} yet, or its page has changed. Nothing was written.`)
  const file = fileURLToPath(new URL('../src/festival-dates.json', import.meta.url))
  const all = JSON.parse(await readFile(file, 'utf8'))
  const childrensDay = moe ? fromMoe(await read(moe), year) : undefined
  if (moe && !childrensDay) throw new Error(`No Children’s Day for ${year} on ${moe}. Nothing was written.`)
  const kept = childrensDay ? [childrensDay] : all[year]?.['childrens-day']
  all[year] = kept ? { ...dates, 'childrens-day': kept } : dates
  await writeFile(file, JSON.stringify(all, null, 2) + '\n')
  console.log(all[year])
  if (!kept) console.log(`Children’s Day is still missing. Run this again with MOE’s release for ${year}.`)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  await main(...process.argv.slice(2)).catch((error) => {
    console.error(error.message)
    process.exitCode = 1
  })
}
