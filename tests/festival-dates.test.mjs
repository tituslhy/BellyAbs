import assert from 'node:assert/strict'
import { access, readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { fromMoe, fromMom } from '../scripts/festival-dates.mjs'

const json = async (name) => JSON.parse(await readFile(new URL(`../src/${name}.json`, import.meta.url), 'utf8'))
const row = (name, date) => `<td>\n ${name}<span class="text-date-mobile">${date}</span></td>`

// Made-up dates, laid out as the two ministries lay theirs out.
const mom = [
  row('Chinese New Year', '23 January 2031 - 24 January 2031, Thursday - Friday'),
  row('Hari Raya Puasa', '1 April 2030, Monday'),
  row('Hari Raya Puasa ', '5 January 2031, Sunday'),
  row('Good Friday', '11 April 2031, Friday'),
  row('Hari Raya Haji', '2 June 2031, Monday'),
  row('Vesak Day', '6 May 2031, Tuesday'),
  row('Deepavali', '12 November 2031, Wednesday'),
  row('Hari Raya Puasa', '25 December 2031, Thursday'),
].join('')
const moe = '<p>The scheduled school holidays and public holidays for 2031 will be as follows:</p>' +
  '<td>Children&#39;s Day (for primary schools and primary sections of full schools only)</td><td>Fri 3 Oct</td>'

test('the moving holidays are read for the year asked, and an unpublished year gives nothing', () => {
  assert.deepEqual(fromMom(mom, '2031'), {
    'chinese-new-year': ['2031-01-22', '2031-01-23', '2031-01-24'],
    'hari-raya-puasa': ['2031-01-05', '2031-12-25'],
    'good-friday': ['2031-04-11'],
    'hari-raya-haji': ['2031-06-02'],
    'vesak-day': ['2031-05-06'],
    deepavali: ['2031-11-12'],
  })
  assert.equal(fromMom(mom, '2030'), undefined)
  assert.equal(fromMom(mom, '2032'), undefined)
  assert.equal(fromMoe(moe, '2031'), '2031-10-03')
  assert.equal(fromMoe(moe, '2032'), undefined)
})

test('every festival has its picture and four places, and every year listed is whole', async () => {
  const festivals = await json('festivals')
  for (const { id, places } of festivals) {
    await access(new URL(`../public/${id}.png`, import.meta.url))
    assert.equal(places.length, 4, id)
    for (const [left, top, width, height, face] of places) {
      assert.ok(left >= 0 && top >= 0 && width > 0 && left + width <= 100, id)
      assert.ok(height > 0 && top + height <= 100 && face >= left && face <= left + width, id)
    }
  }
  const moving = festivals.filter((f) => !f.days).map((f) => f.id).sort()
  for (const [year, dates] of Object.entries(await json('festival-dates'))) {
    // Children's Day comes from a second list, which may be published later.
    assert.deepEqual(Object.keys(dates).filter((id) => id !== 'childrens-day').sort(), moving.filter((id) => id !== 'childrens-day'), `${year} is missing a festival`)
    for (const day of Object.values(dates).flat()) {
      assert.match(day, new RegExp(`^${year}-\\d\\d-\\d\\d$`))
      assert.equal(new Date(day).toISOString().slice(0, 10), day)
    }
    for (const day of dates['good-friday']) assert.equal(new Date(day).getUTCDay(), 5)
  }
})
