import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { chromium } from 'playwright-core'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { blankEntry, blankFeeling } from '../src/diary.ts'
import { FakeSupabase } from './fake-supabase.ts'

const output = await mkdtemp(join(tmpdir(), 'bellyabs-ui-'))
console.log('Screenshots in', output)
const build = join(output, 'app')
const version = 'v' + JSON.parse(await readFile('package.json', 'utf8')).version
const endpoint = 'https://bellyabs.test'
execFileSync(process.execPath, ['scripts/build.mjs', '--out', build, '--env', '/dev/null'], {
  env: {
    ...process.env,
    BELLYABS_SUPABASE_URL: endpoint,
    BELLYABS_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_example',
  },
})
const server = spawn(process.execPath, ['scripts/serve.mjs', '--port', '0', '--dir', build], {
  stdio: ['ignore', 'pipe', 'inherit'],
})
let browser
try {
  const [line] = await Promise.race([
    once(server.stdout, 'data'),
    once(server, 'exit').then(() => { throw new Error('Local server stopped before startup') }),
  ])
  const url = String(line).trim().split(' ').at(-1)
  browser = await chromium.launch({ channel: 'chrome', headless: true })
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    timezoneId: 'Asia/Singapore',
  })
  const fake = new FakeSupabase()
  const email = 'sam@example.test'
  const password = 'fictional-password'
  fake.addPerson('sam', email, password)
  fake.addPerson('lee', 'lee@example.test', password)
  const now = new Date('2026-12-31T04:00:00Z')
  fake.today = '2026-12-31'
  // Match the browser clock even when this runs years before or after the fixture date.
  const session = fake.session.bind(fake)
  fake.session = (id) => ({
    ...session(id, Math.floor((now.getTime() - Date.now()) / 1000) + 3600),
    expires_in: 3600,
  })
  let trainingStatus = 200
  let slow // while set, Dad Band’s answer waits for it
  const training = {
    days: 3,
    today: '2026-12-31',
    earlier: [],
    workouts: [
      { date: '2026-12-28', type: 'gym', minutes_actual: 22.5, estimated_calories: [90, 130], knee: 'grumbly', areas: ['legs', 'back', 'arms', 'shoulders', 'core'], moves: [
        { name: 'One-arm dumbbell row', sets: [{ reps_per_side: 8, kg: 7 }, { reps_per_side: 8, kg: 7 }] },
        { name: 'Quad machine, bottom half', sets: [{ reps: 10, kg: 9 }, { reps: 9, kg: 9, cut_short: true }] },
        { name: 'Farmer carry', best_set_only: { seconds: 20, kg_per_hand: 10 } },
        { name: 'Slow twists' },
      ] },
      { date: '2026-12-28', type: 'walk', minutes_actual: 12, knee: null, areas: [], moves: [] },
      { date: '2026-12-26', type: 'girls', minutes_actual: 8, estimated_calories: [20, 30], knee: 'good', areas: ['legs'], moves: [{ name: 'Glute bridge', sets: [{ reps: 12 }] }] },
      { date: '2026-12-18', type: 'bike', minutes_actual: 15, knee: null, areas: ['legs'], moves: [] },
    ],
  }
  let offline = false
  let hold // while set, saves wait for it
  const setOffline = async (value) => {
    offline = value
    await context.setOffline(value)
  }
  await context.route('**/*', async (route) => {
    const request = route.request()
    const target = new URL(request.url())
    if (target.origin === new URL(url).origin) return route.continue()
    if (offline || target.origin !== endpoint) return route.abort()
    const headers = {
      'access-control-allow-origin': new URL(url).origin,
      'access-control-allow-methods': 'GET, POST, PATCH, DELETE, OPTIONS',
      'access-control-allow-headers': request.headers()['access-control-request-headers'] || '*',
    }
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    if (target.pathname === '/functions/v1/dadband') {
      assert.equal(request.method(), 'POST')
      assert.ok(!request.postData())
      const token = (await request.allHeaders()).authorization.split('.')[1]
      const owner = JSON.parse(Buffer.from(token, 'base64url')).sub === 'sam'
      const status = owner ? trainingStatus : 403
      await slow
      return route.fulfill({ status, headers, json: status === 200 ? training : {} })
    }
    if (hold && request.method() === 'POST') await hold
    const response = await fake.fetch(request.url(), {
      method: request.method(),
      headers: await request.allHeaders(),
      body: request.postDataBuffer(),
    })
    await route.fulfill({
      status: response.status, headers: { ...headers, ...Object.fromEntries(response.headers) },
      body: await response.text(),
    })
  })
  const page = await context.newPage()
  page.setDefaultTimeout(4000)
  const errors = []
  page.on('pageerror', (error) => errors.push(String(error)))
  const button = (name) => page.getByRole('button', { name, exact: true })
  const input = (name) => page.getByLabel(name, { exact: true })
  const visible = (text) => page.getByText(text, { exact: true }).first().waitFor()
  const snap = async (name) => {
    await page.evaluate(() => document.fonts.ready)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    await page.screenshot({ path: join(output, name + '.png'), fullPage: !name.startsWith('picker'), animations: 'disabled' })
  }
  const widths = [320, 390, 1280]
  const layouts = async (prefix) => {
    for (const width of widths) {
      await page.setViewportSize({ width, height: 844 })
      await snap(prefix + '-' + width)
    }
    await page.setViewportSize({ width: 390, height: 844 })
  }
  const signedOut = async () => {
    await button('Sign in').waitFor()
    assert.equal(await page.locator('nav, .meals, .quick, .settings, dialog').count(), 0)
    assert.equal(await page.getByText('Test iced latte').count(), 0)
  }
  const focus = () => page.evaluate(() => window.dispatchEvent(new Event('focus')))
  const copy = page.getByText('Can’t reach your online diary. You can look back, and log again once you’re connected.', {exact: true})
  const shown = async (picture) => {
    await page.locator(picture).waitFor()
    await page.waitForFunction((css) => document.querySelector(css)?.naturalWidth > 0, picture)
  }
  const disabled = async (...controls) => {
    for (const control of controls) assert.ok(await control.isDisabled(), String(control))
  }
  // The app opens on Home. Bao's food page is behind the Food door, and the doctor's behind Body.
  const door = async (which) => {
    await button('Home').click()
    await page.locator('.hub-door.' + which).click()
  }
  const food = () => door('food')
  const clinic = () => door('body')
  // Trends is the other side of Bao's page.
  const trends = async () => {
    await door('food')
    await button('Trends').click()
  }
  // Four equal columns, with the whole + inside the bar.
  const bar = async () => {
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 })
      const { names, widths, inside } = await page.locator('nav').evaluate((nav) => {
        const box = nav.getBoundingClientRect()
        const plus = nav.querySelector('.add svg').getBoundingClientRect()
        const buttons = [...nav.querySelectorAll('button')]
        return {
          names: buttons.map((b) => b.textContent.trim()),
          widths: buttons.map((b) => b.getBoundingClientRect().width),
          inside: plus.top >= box.top && plus.bottom <= box.bottom,
        }
      })
      assert.deepEqual(names, ['Home', 'Log', 'Journal', 'You'])
      assert.ok(Math.max(...widths) - Math.min(...widths) < 1)
      assert.equal(inside, true)
    }
    await page.setViewportSize({ width: 390, height: 844 })
  }
  const themeColour = () => page.locator('meta[name="theme-color"]').getAttribute('content')
  await page.clock.setFixedTime(now)
  await page.goto(url)
  await signedOut()
  assert.equal(await input('Email').getAttribute('autocomplete'), 'username')
  assert.equal(await input('Password').getAttribute('autocomplete'), 'current-password')
  await visible(version)
  await layouts('sign-in')
  await input('Email').fill(email)
  await page.keyboard.press('Tab')
  await page.keyboard.type('incorrect')
  await page.keyboard.press('Enter')
  await page.getByRole('alert').filter({hasText: /email or password/i}).waitFor()
  assert.equal(await input('Email').inputValue(), email)
  await input('Password').fill(password)
  for (const [status, message] of [[429, /too many tries/i], [400, /something went wrong/i]]) {
    fake.intercept = () => Response.json({ msg: 'Try again' }, { status })
    await button('Sign in').click()
    await page.getByRole('alert').filter({ hasText: message }).waitFor()
  }
  fake.intercept = () => undefined
  await setOffline(true)
  await button('Sign in').click()
  await page.getByRole('alert').filter({ hasText: /can’t reach your online diary/i }).waitFor()
  await setOffline(false)
  fake.intercept = method => method === 'GET' ? Response.json({ message: 'Error' }, { status: 400 }) : undefined
  await button('Sign in').click()
  await button('Retry').waitFor()
  assert.equal(await page.locator('nav').count(), 0)
  fake.intercept = () => undefined
  await button('Retry').click()
  await page.locator('.hub').waitFor()
  await visible(version)
  assert.equal(await themeColour(), '#ffebc6')
  assert.equal(await button('Home').getAttribute('aria-current'), 'page')
  await visible('No entries logged today')
  await visible('Nothing to report')
  await visible('No aches this week.')
  await shown('.hub-friend.coach img[src^="/cheong-fun"]')
  await button('Hear from Coach Cheong Fun').click()
  await page.locator('.hub-speech').getByText('Rest day also counts. I’m the coach, I decide.').waitFor()
  await button('Hear from Bao').click()
  await visible('3 days ago')
  await visible('Most: legs')
  assert.deepEqual(await page.locator('.hub-dot.training b').allTextContents(), ['1', '2'])
  // Back is level with arms and the rest on days, and legs has the most.
  assert.deepEqual(await page.locator('.hub-grid-name strong').allTextContents(),
    ['Legs', 'Arms', 'Shoulders', 'Back', 'Core', 'Chest', 'Walk & bike'])
  assert.equal(await page.locator('.hub-grid-day').count(), 14)
  await visible('Moving, last 14 days: about 110 to 160 kcal, from 2 of 4 workouts')
  await button('Mon 28 Dec: 2 workouts').click()
  await visible('Knee grumbly')
  await visible('about 90 to 130 kcal')
  await visible('Best set: 20 s × 10 kg each hand')
  assert.equal(await page.locator('.hub-workouts li').count(), 2)
  await layouts('home-grid-day')
  await button('Mon 28 Dec: 2 workouts').click()
  assert.equal(await page.locator('.hub-door.training').getAttribute('href'), 'https://dad-band.vercel.app/')
  await layouts('home-empty')
  await setOffline(true)
  await visible('Workouts will show when you’re online.')
  assert.equal(await page.locator('.hub-workouts, .hub-door.training .hub-metric, .hub-dot.training').count(), 0)
  trainingStatus = 404
  await setOffline(false)
  await visible('Dad Band isn’t connected yet.')
  trainingStatus = 502
  await focus()
  await visible('Dad Band couldn’t answer. Try again later.')
  trainingStatus = 200
  await focus()
  await visible('3 days ago')
  // The longest things the Coach can say still have to fit.
  Object.assign(training, { days: null, today: '2027-01-01' })
  await focus()
  await visible('No workouts in Dad Band yet')
  await visible('Dad Band is on another date')
  await layouts('home-training')
  Object.assign(training, { days: 3, today: '2026-12-31' })
  await focus()
  await visible('3 days ago')
  // Just after a workout Bao is at the barbell on his own page.
  const untouched = training.workouts
  const lifted = { date: '2026-12-31', time: '11:00', type: 'gym', minutes_actual: 20, knee: 'good', areas: ['back'], moves: [] }
  Object.assign(training, { days: 0, workouts: [lifted, ...untouched] })
  await focus()
  await food()
  await shown('.bao.lifting img[src="/bao-deadlift.webp"]')
  await layouts('bao-lifting')
  // Coming back to the app asks Dad Band again, and he stays at the barbell while it answers.
  let answer
  slow = new Promise((done) => { answer = done })
  await focus()
  await page.waitForTimeout(300)
  assert.equal(await page.locator('.bao.lifting').count(), 1)
  slow = undefined
  answer()
  Object.assign(training, { days: 3, workouts: untouched })
  await focus()
  await page.locator('.bao:not(.lifting)').waitFor()
  await button('Home').click()
  await visible('3 days ago')
  await bar()
  await button('Add entry').click()
  await page.getByRole('dialog', { name: 'What happened?' }).waitFor()
  await layouts('home-add')
  await button('I spent something').click()
  const money = page.getByRole('heading', { name: 'Money', exact: true })
  await money.waitFor()
  await visible('Nothing yet')
  await layouts('money-empty')
  await button('Home').click()
  await page.locator('.hub-door.money').click()
  await money.waitFor()
  await button('Home').click()
  await button('Add entry').click()
  await button('I feel something').click()
  assert.equal(await button('Feeling something').getAttribute('aria-pressed'), 'true')
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'sheet-title')
  await button('Close').click()
  await button('Add entry').click()
  await button('I ate something').click()
  assert.equal(await button('Ate something').getAttribute('aria-pressed'), 'true')
  await button('Close').click()
  await button('View daily totals for the week').click()
  await page.getByRole('dialog', { name: 'Your week' }).waitFor()
  await layouts('week-totals')
  // The title takes focus as the sheet opens. A tap shows no box round it, a keyboard does.
  const titleOutline = () => page.locator('#sheet-title').evaluate((title) => getComputedStyle(title).outlineStyle)
  assert.equal(await titleOutline(), 'none')
  assert.ok(await page.locator('.hub-totals table').evaluate((table) =>
    table.getBoundingClientRect().left - table.closest('dialog').getBoundingClientRect().left >= 14 &&
    table.closest('dialog').getBoundingClientRect().right - table.getBoundingClientRect().right >= 14))
  await button('Close').click()
  await button('View daily totals for the week').press('Enter')
  await page.getByRole('dialog', { name: 'Your week' }).waitFor()
  assert.equal(await titleOutline(), 'solid')
  await button('Close').click()
  await food()
  assert.equal(await themeColour(), '#f3e5ff')
  await visible('Quick add')
  await visible(version)
  await snap('empty')
  // Claude may leave Bao a line for a day. The longest one still fits, and it is never treated as HTML.
  const longest = 'You had a long day and still wrote it all down. <b>That counts.</b> Tomorrow starts with kopi, and nobody is keeping score. I saved you a warm seat by the soup.'
  assert.equal(longest.length, 160)
  fake.people.get('sam').bao_lines = [
    { id: '2026-12-31', details: { line: longest } },
    { id: '2026-12-30', details: { line: 'Yesterday was soup day.' } },
  ]
  await focus()
  await page.locator('.bubble').getByText(longest).waitFor()
  await layouts('bao-line')
  // Workouts show in the Journal before anything else has been logged.
  await button('Journal').click()
  await page.locator('.journal-workout').first().waitFor()
  assert.equal(await page.locator('.journal-workout').count(), 4)
  await button('Training').click()
  await page.locator('.journal summary').first().click()
  await visible('One-arm dumbbell row')
  await visible('23 min · about 90 to 130 kcal · knee grumbly')
  await layouts('journal-training')
  await button('Food').click()
  await visible('Your meals will appear here as you log them.')
  await shown('.journal-empty img[src="/bao-company.webp"]')
  await layouts('journal-empty')
  await food()
  await button('Add entry').click()
  await input('Name').fill('KFC Doom 2 piece meal, $13.95')
  await button('Estimate from text').click()
  assert.equal(await input('Energy').inputValue(),'970')
  assert.equal(await input('Amount paid').inputValue(),'13.95')
  await input('Energy').fill('950')
  await input('Amount paid').fill('14.50')
  await button('Save entry').click()
  await visible('S$14.50')
  await page.reload()
  await food()
  await visible('S$14.50')
  await page.getByText('KFC Doom Chicken 2 pcs Meal',{exact:true}).click()
  assert.equal(await input('Energy').inputValue(),'950')
  await button('Delete entry').click()
  await button('Confirm delete').click()
  await page.getByRole('dialog').waitFor({state:'detached'})
  await button('Add entry').click()
  await input('Name').fill('KFC Doom Burger Meal $9.95')
  await input('Amount paid').fill('0')
  await input('Energy').fill('900')
  await button('Estimate from text').click()
  assert.equal(await input('Amount paid').inputValue(),'0')
  assert.equal(await input('Energy').inputValue(),'900')
  await button('Close').click()
  await page.route('**/api/estimate', async route=>{
    assert.deepEqual(route.request().postDataJSON(),{description:'Fictional lunch'})
    await route.fulfill({json:{name:'Lunch',kind:'food',kcal:400,cents:1234,source:'AI estimate'}})
  })
  await button('Add entry').click()
  await input('Name').fill('Fictional lunch $5')
  await button('Estimate from text').click()
  await button('Ask Bao online').click()
  await visible('AI estimate')
  assert.equal(await input('Amount paid').inputValue(),'5.00')
  await button('Close').click()
  await button('Add entry').click()
  await input('Name').fill('Test iced latte')
  await button('Drink').click()
  await input('Amount paid').fill('8.50')
  await input('Energy').fill('380')
  await input('Caffeine').fill('150')
  await button('Half').click()
  await button('NETS').click()
  await input('Save as favourite').check()
  await snap('form')
  await button('Save entry').click()
  await visible('S$8.50')
  await visible('75 mg')
  await page.reload()
  await food()
  await visible('Test iced latte')
  await page.getByText('Test iced latte', { exact: true }).last().click()
  await button('All').click()
  await button('Save entry').click()
  await visible('150 mg')
  await button('Add entry').click()
  await page.getByRole('dialog').getByText('Test iced latte', { exact: true }).click()
  assert.equal(await input('Portion (%)').inputValue(), '50')
  await input('Name').fill('A gift')
  await input('Amount paid').fill('0')
  await button('Save entry').click()
  await button('Keep and save').click()
  await visible('S$0.00')
  await button('You').click()
  const downloaded = page.waitForEvent('download')
  await page.getByRole('link', { name: /Download diary/ }).click()
  const file = await downloaded
  const backup = join(output, file.suggestedFilename())
  await file.saveAs(backup)
  await button('Journal').click()
  await page.getByText('A gift', { exact: true }).click()
  await button('Delete entry').click()
  await button('Confirm delete').click()
  await page.getByText('A gift', { exact: true }).waitFor({ state: 'detached' })
  await button('You').click()
  const choose = button('Restore from a file')
  const selectFile = async (data) => {
    const picking = page.waitForEvent('filechooser')
    await choose.press('Enter')
    await (await picking).setFiles(data)
  }
  const before = structuredClone(fake.people.get('sam'))
  const writes = () => fake.requests.filter(r => r.method !== 'GET').length
  const initialWrites = writes()
  await selectFile({ name: 'broken.json', mimeType: 'application/json', buffer: Buffer.from('{') })
  await page.getByRole('alert').filter({ hasText: /file/i }).waitFor()
  assert.equal(await button('Restore').count(), 0)
  assert.deepEqual(fake.people.get('sam'), before)
  await selectFile(backup)
  await page.getByText(/This file has 2 meals and 1 favourite.*Nothing is replaced/).waitFor()
  await layouts('restore')
  await button('Cancel').press('Enter')
  await button('Restore').waitFor({ state: 'detached' })
  assert.equal(writes(), initialWrites)
  await selectFile(backup)
  fake.intercept = method => method === 'POST' ? new Response(null, { status: 503 }) : undefined
  await button('Restore').press('Enter')
  await page.getByRole('alert').filter({ hasText: /Restoring again is safe/ }).waitFor()
  fake.intercept = () => undefined
  await button('Restore').press('Enter')
  await visible('Added 1 meal and 0 favourites.')
  await button('Journal').click()
  await visible('A gift')
  await visible('S$0.00')
  await shown('.journal .section-heading img[src="/bao-company.webp"]')
  await layouts('journal')
  await page.getByText('A gift', { exact: true }).last().click()
  await button('Delete entry').click()
  await button('Confirm delete').click()
  await page.getByText('A gift', { exact: true }).waitFor({ state: 'detached' })
  await button('Journal').click()
  await visible('Test iced latte')
  await button('Home').click()
  // From 10 pm everyone shares one sleeping picture, and each can still be heard.
  await page.clock.setFixedTime(new Date(now).setUTCHours(15))
  await focus()
  await shown('.hub-scene img[src="/dumplings-asleep.webp"]')
  for (const name of ['Dr. Siew Mai', 'Har Kow, CPA', 'Coach Cheong Fun', 'Bao']) {
    await button('Hear from ' + name).click()
    await page.locator('.hub-byline').getByText(name, { exact: true }).waitFor()
  }
  await layouts('home-night')
  // On New Year's Day the festival picture takes that place.
  await page.clock.setFixedTime(new Date(now).setUTCHours(28))
  await focus()
  await shown('.hub-scene img[src="/new-year.webp"]')
  for (const name of ['Dr. Siew Mai', 'Har Kow, CPA', 'Coach Cheong Fun', 'Bao']) {
    await button('Hear from ' + name).click()
    await page.locator('.hub-byline').getByText(name, { exact: true }).waitFor()
  }
  await layouts('home-new-year')
  await page.clock.setFixedTime(now)
  await focus()
  await page.locator('.hub-cast').waitFor()
  await trends()
  await visible('S$8.50')
  await button('You').click()
  const today = await page.evaluate(() => new Date().toLocaleDateString('sv-SE'))
  await input('Birthday month').selectOption(today.slice(5, 7))
  await input('Birthday day').selectOption(today.slice(8))
  await visible('Saved.')
  await layouts('you')
  // Leaving straight after typing must not lose anything.
  await input('What should Bao call you?').pressSequentially('Mei')
  await food()
  await page
    .getByText(/Happy birthday, Mei/)
    .first()
    .waitFor()
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true))
  // A new version waits for a tap, and never gets in the way of a meal being typed.
  const update = button('Update now')
  await page.reload()
  await food()
  await visible('Test iced latte')
  assert.equal(await update.count(), 0)
  await button('Add entry').click()
  await input('Name').fill('Half-typed laksa')
  const worker = join(build, 'sw.js')
  await writeFile(worker, (await readFile(worker, 'utf8')).replace(/bellyabs-shell-\w+/, 'bellyabs-shell-next'))
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await page.waitForFunction(() => navigator.serviceWorker.getRegistration().then((r) => !!r.waiting))
  assert.equal(await update.count(), 0)
  assert.equal(await input('Name').inputValue(), 'Half-typed laksa')
  await button('Close').click()
  await update.waitFor()
  await layouts('new-version')
  await Promise.all([page.waitForEvent('load'), update.click()])
  await food()
  await visible('Test iced latte')
  assert.equal(await update.count(), 0)
  assert.deepEqual(await page.evaluate(() => caches.keys()), ['bellyabs-shell-next'])
  // Meal reminders stay hidden until their sender is set up. This browser can't really subscribe, so pretend.
  await button('You').click()
  await visible('Your data')
  assert.equal(await page.getByText('Meal reminders').count(), 0)
  await food()
  await page.evaluate(() => {
    let subscription = null
    Notification.requestPermission = async () => 'granted'
    ServiceWorkerRegistration.prototype.showNotification = async () => {}
    PushManager.prototype.getSubscription = async () => subscription
    PushManager.prototype.subscribe = async () => (subscription = {
      endpoint: 'https://web.push.apple.com/fictional',
      toJSON: () => ({ keys: { p256dh: 'fictional', auth: 'fictional' } }),
      unsubscribe: async () => { subscription = null },
    })
  })
  let reminder
  fake.intercept = (method, path) => {
    if (path.includes('/push_key')) return Response.json([{ key: 'fictional' }])
    if (!path.includes('/reminders')) return undefined
    if (method === 'GET') return Response.json(reminder ? [reminder] : [])
    return new Response(null, { status: 204 })
  }
  await button('You').click()
  const remind = input('Remind me on this device')
  await remind.waitFor()
  await layouts('reminders-off')
  await remind.click()
  await input('Lunch').waitFor()
  assert.ok(await remind.isChecked())
  await input('Lunch').selectOption({ label: '12:30 pm, nudge at 2:30 pm' })
  await input('Breakfast').selectOption('')
  await page.waitForFunction(() => !document.querySelector('.meal-times select').disabled)
  reminder = fake.requests.findLast((r) => r.path.includes('/reminders') && r.method === 'POST').body
  assert.deepEqual([reminder.breakfast, reminder.lunch, reminder.dinner], [null, '12:30', '19:00'])
  await layouts('reminders-on')
  await food()
  await button('You').click()
  await input('Lunch').waitFor()
  assert.equal(await input('Lunch').inputValue(), '12:30')
  await remind.click()
  await input('Lunch').waitFor({ state: 'detached' })
  assert.equal(fake.requests.findLast((r) => r.path.includes('/reminders')).method, 'PATCH')
  fake.intercept = () => undefined
  await food()
  await setOffline(true)
  await page.reload()
  await copy.waitFor()
  await disabled(button('Add entry'))
  await layouts('home-copy')
  await food()
  await visible('Test iced latte')
  await page.getByText(/Saved copy from .*2026.*12:00/).waitFor()
  // Bao dresses for the time in Singapore, and every outfit is kept for offline use.
  for (const [hour, name] of [[4, 'bao'], [6, 'bao-afternoon'], [10, 'bao-dinner'], [14, 'bao-night'], [21, 'bao-morning'], [4, 'bao']]) {
    await page.clock.setFixedTime(new Date(now).setUTCHours(hour))
    await focus()
    await shown(`.bao img[src="/${name}.webp"]`)
  }
  await disabled(button('Add entry'), button('Add'), button('Chicken rice'))
  await layouts('copy')
  await page.getByRole('button', { name: /^Select day,/ }).click()
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('Enter')
  await page.locator('.bubble').getByText('Yesterday was soup day.').waitFor()
  await food()
  await page.locator('.meals').getByText('Test iced latte').click()
  await disabled(input('Name'), button('Delete entry'), button('Save entry'))
  await page.locator('dialog summary').click()
  await disabled(input('Notes'))
  await button('Close').click()
  await button('Ask Bao').click()
  await button('What did I spend on drinks this week?').click()
  await visible('S$8.50 in logged drink prices.')
  await page.keyboard.press('Escape')
  await button('Journal').click()
  await visible('Test iced latte')
  await button('Home').click()
  await trends()
  await visible('S$8.50')
  await button('You').click()
  await disabled(input('Birthday month'), input('Birthday day'), input('Keep Bao quiet'),
    button('Remove Test iced latte from favourites'), choose)
  const href = await page.getByRole('link', { name: /Download diary/ }).getAttribute('href')
  const download = JSON.parse(decodeURIComponent(href.split(',')[1]))
  assert.equal(download.entries[0].name, 'Test iced latte')
  assert.ok(!('copySavedAt' in download))
  assert.doesNotMatch(JSON.stringify(download), /minutes_actual|grumbly|workouts/)
  await food()
  await page.getByRole('button', { name: /^Select day,/ }).click()
  await button('Next month').click()
  await visible('January 2027')
  await page.keyboard.press('Escape')
  await setOffline(false)
  await copy.waitFor({state:'detached'})
  assert.ok(await button('Add entry').isEnabled())
  await page.getByText('Chicken rice', { exact: true }).first().click()
  await input('Name').fill('Different meal')
  await button('Save entry').click()
  await button('Clear values').click()
  assert.equal(await input('Energy').inputValue(), '')
  await button('Close').click()
  await page.getByText('Chicken rice', { exact: true }).first().click()
  await input('Amount paid').fill('6.80')
  // Nothing closes the form while a save is on its way, so a failed one is always seen.
  let release
  hold = new Promise((resolve) => { release = resolve })
  fake.intercept = (method) => method === 'POST' ? new Response(null, { status: 503 }) : undefined
  await button('Save entry').click()
  await page.getByText('Saving…').waitFor()
  await disabled(button('Close'))
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await page.mouse.click(5, 5)
  release()
  hold = undefined
  await page.getByRole('alert').filter({ hasText: /your changes are still here/i }).waitFor()
  assert.equal(await input('Amount paid').inputValue(), '6.80')
  fake.intercept = () => undefined
  // The write succeeds, then the connection drops before the next read.
  fake.intercept = (method) => method === 'GET' ? new Response(null, {status:503}) : undefined
  await button('Save entry').click()
  await visible('S$15.30')
  await copy.waitFor()
  assert.equal(await page.locator('dialog').count(), 0)
  fake.intercept = () => undefined
  await button('Try again').click()
  await copy.waitFor({state:'detached'})
  await page.reload()
  await food()
  await visible('S$15.30')
  const openCalendar = () => page.getByRole('button', { name: /^Select day,/ }).click()
  const picker = page.getByRole('dialog', { name: 'Choose a diary date' })
  await openCalendar()
  await snap('calendar')
  await picker.getByRole('button', { name: /31 December 2026, birthday, meals logged/ }).waitFor()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: /^Select day, .*1 January 2027/ }).waitFor()
  await openCalendar()
  await button('January 2027').click()
  await button('Next year').click()
  await button('Feb').click()
  await picker.getByRole('button', { name: /29 February 2028/ }).click()
  await openCalendar()
  await button('Next month').click()
  await visible('March 2028')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: /^Select day, .*29 February 2028/ }).waitFor()
  await openCalendar()
  await picker.getByRole('button', { name: 'Today', exact: true }).click()
  await visible('S$15.30')
  for (const width of widths) {
    await page.setViewportSize({ width, height: 844 })
    await snap('today-' + width)
    await openCalendar()
    await snap('picker-' + width)
    assert.ok(await picker.evaluate((el) => el.scrollWidth <= el.clientWidth))
    await button('Close calendar').click()
  }
  await button('Details').click()
  // Known amounts add up. A nutrient nobody knows says so instead of showing a zero.
  await page.locator('.details > div').filter({ hasText: 'Cholesterol' }).getByText('Not available').waitFor()
  await layouts('details')
  await page.keyboard.press('Escape')
  await button('Ask Bao').click()
  await page.getByRole('dialog').waitFor()
  await page.keyboard.press('Escape')
  // The switch between Bao's two sides stays put and keeps the keyboard's place.
  const switchTop = async () => (await page.locator('.bao-switch').boundingBox()).y
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 844 })
    const top = await switchTop()
    await button('Trends').click()
    assert.equal(await switchTop(), top)
    assert.equal(await button('Trends').getAttribute('aria-pressed'), 'true')
    assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Trends')
    await button('Today').click()
    assert.equal(await switchTop(), top)
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await bar()
  await button('Trends').click()
  await shown('.trends img[src="/bao-dashboard.webp"]')
  await layouts('trends')
  await snap('week')
  await page.locator('.chart button').first().click()
  await page.getByRole('button', { name: /^Select day, .*28 December/ }).waitFor() // the phone has no day heading
  assert.equal(await button('Today').getAttribute('aria-pressed'), 'true')
  await layouts('past-day')
  await button('Trends').click()
  await page.setViewportSize({ width: 320, height: 700 })
  await button('Add entry').click()
  await input('Name').fill('Pear tea')
  await button('Drink').click()
  await input('Amount paid').fill('3.20')
  await input('Date').fill('2026-12-30')
  await input('Time').fill('16:05')
  await input('Portion (%)').fill('65')
  await page.locator('dialog summary').click()
  for (const [i, name] of ['Energy','Caffeine','Protein','Carbs','Fat','Saturated fat','Fibre','Sugar','Sodium','Cholesterol'].entries())
    await input(name).fill(String(i + 1))
  await input('Source').fill('Test label')
  await input('Notes').fill('Less ice')
  await input('Save as favourite').check()
  const fields = () => page.locator('.entry-form input, .entry-form textarea, button[aria-pressed]').evaluateAll(
    nodes => nodes.map(node => [node.value, node.checked, node.getAttribute('aria-pressed')]))
  const draft = await fields()
  fake.intercept = (method) => method === 'GET' ? Response.json({message:'Unavailable'}, {status:400}) : undefined
  await focus()
  await button('Retry').waitFor()
  assert.deepEqual(await fields(), draft)
  fake.intercept = () => undefined
  await button('Retry').click()
  await button('Retry').waitFor({ state: 'detached' })
  await setOffline(true)
  await button('Save entry').click()
  await page.locator('dialog [role="alert"]').filter({hasText:/safe to save again/i}).waitFor()
  assert.deepEqual(await fields(), draft)
  await focus()
  await page.locator('dialog').getByRole('button', {name:'Try again'}).waitFor()
  await disabled(button('Save entry'))
  assert.deepEqual(await fields(), draft)
  await snap('offline-draft')
  await setOffline(false)
  await button('Try again').waitFor({state:'detached'})
  assert.deepEqual(await fields(), draft)
  await button('Save entry').click()
  await visible('Pear tea')
  await button('Trends').click()
  await page.getByLabel('Measure').selectOption('Cholesterol')
  await visible('6.5 mg*')
  await page.getByLabel('Measure').selectOption('Saturated fat')
  await visible('3.9 g*')
  await button('You').click()
  await button('Sign out').click()
  await button('Cancel').click()
  await button('Sign out').click()
  await button('Confirm sign out').click()
  await signedOut()
  await focus()
  await page.reload()
  await signedOut()
  await input('Email').fill('lee@example.test')
  await input('Password').fill(password)
  await button('Sign in').click()
  await visible('Dad Band isn’t connected yet.')
  assert.equal(await page.locator('.hub-workouts').count(), 0)
  await food()
  await visible('Quick add')
  assert.equal(await page.locator('.meals button').count(), 0)
  assert.equal(await page.getByText('Test iced latte').count(), 0)
  // Even if an old refresh returns after a refused save, keep only the warned draft.
  await button('Add entry').click()
  await input('Name').fill('Plum tea')
  const held = Promise.withResolvers()
  const started = page.waitForRequest(request => request.method() === 'GET' && request.url().includes('/entries'))
  fake.intercept = (method, path) => {
    if (path.includes('save_meal')) return Response.json({ message: 'Expired' }, { status: 401 })
    if (method === 'GET' && path.includes('/entries')) return held.promise
  }
  await focus()
  await started
  await button('Save entry').click()
  await page.getByRole('alert').filter({ hasText: /login has ended.*clear this draft/i }).waitFor()
  assert.equal(await input('Name').inputValue(), 'Plum tea')
  const late = page.waitForResponse(response => response.url().includes('/entries'))
  held.resolve(Response.json([]))
  await (await late).finished()
  await focus()
  await button('Sign in').click()
  await signedOut()

  // A separate diary keeps Sam's meal and Bao checks independent of ongoing feelings.
  fake.intercept = () => undefined
  const rin = fake.addPerson('rin', 'rin@example.test', password)
  const cough = {
    ...blankFeeling('2026-12-29'), id: 'cough', type: 'cold', name: 'Cough', level: 'mild',
    extra: { recordedBy: 'fictional helper' },
  }
  rin.feelings.push({ id: cough.id, details: cough })
  const tea = { ...blankEntry(today), id: 'tea', name: 'Mint tea', kind: 'drink', time: '08:00', cents: 240 }
  rin.entries.push({ id: tea.id, details: tea })
  await input('Email').fill('rin@example.test')
  await input('Password').fill(password)
  await button('Sign in').click()
  await shown('.hub-pair img[src="/bao-unwell.webp"]')
  await shown('.hub-friend.kow img[src^="/har-kow"]')
  assert.equal(await page.locator('.hub-cast img[src^="/doctor-siu-mai"]').count(), 0)
  await page.locator('.hub-speech').getByText(/Any news on the cough/).waitFor()
  await button('Hear from Dr. Siew Mai').click()
  await page.locator('.hub-speech').getByText('I’ve seen worse. I’ve been steamed.').waitFor()
  await button('Hear from Har Kow, CPA').click()
  await page.locator('.hub-speech').getByText(/S\$2\.40 noted so far this month/).waitFor()
  await button('Hear from Bao').click()
  await layouts('home-unwell')
  await food()
  await shown('.bao img[src="/bao-unwell.webp"]')
  await page.locator('.bubble').getByText(/Any news on the cough/).waitFor()
  await layouts('bao-unwell')
  await page.locator('.ongoing-name').click()
  await button('Meh').click()
  await button('Save entry').click()
  await page.locator('.ongoing-name').filter({ hasText: 'day 3 · meh' }).waitFor()
  const savedCough = () => rin.feelings.find(row => row.id === cough.id).details
  assert.deepEqual(savedCough().extra, cough.extra)
  assert.equal(savedCough().last_day, '2026-12-29')
  // A feeling started on Home saves from there and lands on Bao’s page.
  await button('Home').click()
  await button('Add entry').click()
  await button('I feel something').click()
  await input('What’s bothering you?').fill('Headache')
  await button('Head').click()
  await button('Mild').click()
  await input('Time, if known').fill('10:00')
  await button('It’s gone').click()
  await page.getByText('Medicine, doctor and notes', { exact: true }).click()
  await input('Saw a doctor on').fill(today)
  await input('Medical bill').fill('32.80')
  await button('Cash').click()
  await input('Anything else').fill('After a morning walk')
  await layouts('feeling-form')
  await button('Save entry').click()
  await page.locator('.bao').waitFor()
  await visible('Headache')
  await visible('S$32.80')
  await visible('S$2.40')
  await button('Journal').click()
  await input('Search diary').fill('morning walk')
  await visible('Headache')
  assert.equal(await page.locator('.meals button').count(), 1)
  await button('Home').click()
  await trends()
  await visible('S$2.40')
  assert.doesNotMatch(await page.locator('.trends').innerText(), /32\.80|35\.20/)
  await clinic()
  assert.equal(await themeColour(), '#ffffff')
  await shown('.doctor img[src="/doctor-siu-mai-soup.webp"]')
  await visible('Medical bills · S$32.80 across 1 entry')
  await visible('I’ve seen worse. I’ve been steamed.')
  await layouts('clinic')
  // She shakes at every touch, and says what she was saying.
  for (let touch = 0; touch < 2; touch++) {
    await button('Dr. Siew Mai').click()
    await page.locator('.portrait.shaking').waitFor()
    await page.locator('.portrait.shaking').waitFor({ state: 'detached' })
  }
  await visible('I’ve seen worse. I’ve been steamed.')
  await button('December, 2 entries').click()
  const month = page.getByRole('dialog', { name: 'December 2026' })
  await month.getByRole('button', { name: /30 Dec, No entry/ }).click()
  await month.getByText('No entry', { exact: true }).waitFor()
  for (const width of widths) {
    await page.setViewportSize({ width, height: 844 })
    await snap('picker-clinic-' + width)
    assert.ok(await month.evaluate(el => el.scrollWidth <= el.clientWidth))
    assert.ok(await month.locator('.month-days button').evaluateAll(days =>
      days.length === 31 && days.every(day => day.offsetWidth >= 44 && day.offsetHeight >= 44)))
  }
  await button('Close month').click()
  await button('Still there').click()
  await button('✓ Still there').waitFor()
  assert.equal(savedCough().last_day, today)
  assert.deepEqual(savedCough().extra, cough.extra)
  await page.locator('.clinic-filters button').filter({ hasText: 'Head' }).click()
  await visible('Head entries')
  await page.locator('.clinic summary').click()
  await visible('Suspects, not proof')
  await page.locator('.before').getByText('Mint tea').waitFor()
  await layouts('clinic-head')
  await button('Show all').click()
  await button('December, 2 entries').click()
  await month.getByRole('button', { name: /30 Dec, Cold & flu · Cough/ }).click()
  await month.getByText('Cold & flu · Cough · meh', { exact: true }).waitFor()
  await page.keyboard.press('Escape')
  await food()
  await page.locator('.bubble').getByText(/Rest up/).waitFor()

  await setOffline(true)
  await page.reload()
  await copy.waitFor()
  await food()
  await shown('.bao img[src="/bao-unwell.webp"]')
  await disabled(button('Add entry'), button('✓ Still there'), button('Better'))
  await page.locator('.ongoing-name').click()
  await disabled(input('What’s bothering you?'), button('Save entry'), button('Delete entry'))
  await button('Close').click()
  await clinic()
  await shown('.doctor img[src="/doctor-siu-mai-soup.webp"]')
  await disabled(button('✓ Still there'), button('Better'))
  await setOffline(false)
  await copy.waitFor({ state: 'detached' })
  await button('Better').click()
  await visible('Discharged. Don’t come back too soon.')
  await shown('.doctor img[src="/doctor-siu-mai-celebrating.webp"]')
  await button('Home').click()
  await shown('.hub-friend img[src="/doctor-siu-mai-celebrating.webp"]')
  await food()
  assert.equal(savedCough().over, true)
  assert.equal(savedCough().last_day, today)
  await button('You').click()
  const withFeelings = page.waitForEvent('download')
  await page.getByRole('link', { name: /Download diary/ }).click()
  const rinFile = join(output, 'rin.json')
  await (await withFeelings).saveAs(rinFile)
  await food()
  await page.locator('.meals').getByText('Headache').click()
  await button('Delete entry').click()
  await button('Confirm delete').click()
  await page.locator('dialog').waitFor({ state: 'detached' })
  await button('You').click()
  await selectFile(rinFile)
  await page.getByText(/This file has 1 meal, 0 favourites and 2 feelings/).waitFor()
  await button('Restore').click()
  await visible('Added 0 meals, 0 favourites and 1 feeling.')
  await food()
  await visible('S$32.80')

  // A check-up's own day is the day of the visit, so moving it leaves no old doctor's date behind.
  const dentist = { ...blankFeeling('2026-12-20'), id: 'dentist', type: 'checkup', name: 'Dentist', over: true, doctor: '2026-12-20' }
  rin.feelings.push({ id: dentist.id, details: dentist })
  await focus()
  await button('Journal').click()
  await page.locator('.meals').getByText('Dentist').click()
  await input('Day of the visit').fill('2026-12-21')
  await button('Save entry').click()
  await page.locator('dialog').waitFor({ state: 'detached' })
  const { date, last_day, doctor } = rin.feelings.find(row => row.id === dentist.id).details
  assert.deepEqual({ date, last_day, doctor }, { date: '2026-12-21', last_day: '2026-12-21', doctor: null })
  rin.doctor_lines.push({ id: today, details: { line: longest } })
  await focus()
  await clinic()
  await visible(longest)
  await layouts('clinic-long')
  fake.intercept = (method, path) => method === 'GET' && path.includes('/feelings')
    ? Response.json({ message: 'Unavailable' }, { status: 400 }) : undefined
  await focus()
  await page.locator('.clinic [role=status]').filter({ hasText: 'couldn’t be loaded' }).waitFor()
  assert.equal(await page.locator('.clinic .bubble, .clinic-months').count(), 0)
  await button('Home').click()
  await visible('Your feelings couldn’t be loaded')
  await visible('Couldn’t load your feelings')
  assert.doesNotMatch(await page.locator('.hub').innerText(), /days? clear|Nothing to report|No sick days/)
  await layouts('home-unreadable')
  fake.intercept = () => undefined

  // Har Kow: a card, something added by hand and a regular bill, then the month.
  await page.reload()
  await page.locator('.hub').waitFor()
  await button('You').click()
  await input('Card nickname').fill('Blue card')
  await button('Add card').click()
  await button('Rename Blue card').waitFor()
  await layouts('cards')
  await button('Home').click()
  await page.locator('.hub-door.money').click()
  await button('add one by hand').click()
  await input('What was it?').fill('Power and water')
  await input('Amount').fill('120.40')
  await button('Home & bills').click()
  await button('Blue card').click()
  await layouts('picker-expense')
  await button('Save entry').click()
  await page.getByRole('dialog').waitFor({ state: 'detached' })
  await visible('Power and water')
  await button('Add a regular bill').click()
  await input('What is it?').fill('Phone plan')
  await input('Amount').fill('25')
  await input('Day of the month').fill('1')
  await input('First month').selectOption('2026-12')
  await button('Home & bills').click()
  await button('PayNow').click()
  await button('Save entry').click()
  await page.getByRole('dialog').waitFor({ state: 'detached' })
  await page.locator('.kow-tag.bill').first().waitFor()
  await page.locator('.kow-row').filter({ hasText: 'Day 1' }).click()
  await input('Amount').fill('30')
  await button('Save entry').click()
  await page.getByRole('dialog').waitFor({ state: 'detached' })
  await page.locator('.kow-row').filter({ hasText: 'Day 1' }).getByText('S$30', { exact: true }).waitFor()
  await layouts('money')
  // The bill’s S$25 payment is left out of the month until asked for, and Home says the same.
  const monthTotal = async () => Number((await page.locator('.kow-total > strong').innerText()).replace(/[^\d.]/g, ''))
  const billSwitch = page.getByRole('switch', { name: 'Include regular bills' })
  const everyday = await monthTotal()
  await billSwitch.click()
  assert.ok(Math.abs((await monthTotal()) - everyday - 25) < 0.001)
  await layouts('money-bills')
  await button('Home').click()
  assert.doesNotMatch(await page.locator('.hub-door.money').innerText(), /Without regular bills/)
  await page.locator('.hub-door.money').click()
  await billSwitch.click()
  assert.equal(await monthTotal(), everyday)
  await button('Home').click()
  assert.match(await page.locator('.hub-door.money').innerText(), /Without regular bills/)
  await page.locator('.hub-door.money').click()

  // What the cards give back, worked out from made-up rules, and which to use next.
  await button('Home').click()
  await button('You').click()
  await input('Card nickname').fill('Sky card')
  await button('Add card').click()
  await button('Rename Sky card').waitFor()
  const books = rin
  const rate = (name, version) => {
    const { id } = books.cards.find((row) => row.details.name === name)
    books.card_rates.push({ id, mile_value: null, details: { id, versions: [{ from: '2026-01', asOf: '2026-12-01', ...version }] } })
  }
  rate('Blue card', {
    kind: 'cashback', base: 0.5, minSpendCents: 50_000, caps: { Delivery: 2000 },
    rules: [{ name: 'Example Eats orders', match: { merchants: ['Example Eats'] }, earn: [{ rate: 0.5 }, { rate: 8, cap: 'Delivery', needsMin: true }], for: ['delivery'] }],
  })
  rate('Sky card', { kind: 'miles', base: 1.3, fxFee: 3, rules: [{ name: 'Overseas', match: { currencies: ['FOREIGN'] }, earn: [{ rate: 2 }] }] })
  await page.reload()
  await page.locator('.hub').waitFor()
  await page.locator('.hub-door.money').click()
  await visible('S$120.40 of the S$500 minimum · S$379.60 to go')
  await button('add one by hand').click()
  await input('What was it?').fill('Dinner delivered')
  await input('Amount').fill('42.80')
  await button('Fun').click()
  assert.equal(await input('Where (optional)').count(), 0) // asked only of a card
  await button('Blue card').click()
  await input('Where (optional)').fill(' Example Eats ')
  await button('Online').click()
  await layouts('picker-shop')
  await button('Save entry').click()
  await page.getByRole('dialog').waitFor({ state: 'detached' })
  const saved = books.expenses.find((row) => row.details.name === 'Dinner delivered').details
  assert.deepEqual([saved.merchant, saved.online], ['Example Eats', true])
  await button('Food delivery').click()
  await visible('Better at these:')
  await visible('Only for: Example Eats orders')
  await input('Value of a mile on Sky card').fill('0.02')
  await button('Save').click()
  await page.getByRole('button', { name: 'Save', exact: true }).waitFor({ state: 'detached' })
  assert.equal(books.card_rates.find((row) => row.mile_value != null).mile_value, 0.02)
  await layouts('rewards')
  // Har Kow shakes too, and answers three questions.
  await button('Ask Har Kow').click()
  await page.locator('.kow-says img.shaking').waitFor()
  const asked = page.getByRole('dialog', { name: 'Ask Har Kow' })
  const answers = async (question, ...expected) => {
    await asked.getByRole('button', { name: question }).click()
    for (const text of expected) await asked.locator('.kow-answer').filter({ hasText: text }).waitFor()
  }
  await answers('How much on food this month?', 'food')
  await answers('How much on each card this month?', 'Blue card', 'Sky card')
  await layouts('ask-kow-cards')
  await answers('Where did it go, by category?', 'Everyday spending', 'Regular bills', '%')
  await layouts('ask-kow-categories')
  await button('Close').click()
  await asked.waitFor({ state: 'detached' })
  await page.locator('.kow-month').click()
  await visible('How you paid')
  await visible('Blue card')
  await layouts('month')
  await button('Har Kow').click()
  await page.locator('.kow-row').filter({ hasText: 'Power and water' }).first().click()
  await button('Delete entry').click()
  await button('Confirm delete').click()
  await page.getByRole('dialog').waitFor({ state: 'detached' })
  assert.equal(await page.getByText('Power and water').count(), 0)
  await button('Home').click()
  // The Journal lists spending beside everything else, and a row opens where it can be changed.
  await button('Journal').click()
  await button('Money').click()
  await page.locator('.journal .meals button').filter({ hasText: 'Dinner delivered' }).click()
  await input('What was it?').waitFor()
  assert.equal(await input('What was it?').inputValue(), 'Dinner delivered')
  await button('Close').click()
  await page.getByRole('dialog').waitFor({ state: 'detached' })
  await layouts('journal-money')
  await button('All').click()
  await layouts('journal-all')
  await button('Home').click()

  await button('You').click()
  await button('Sign out').click()
  await button('Confirm sign out').click()
  await signedOut()

  // A browser that still holds the diary from before it went online.
  fake.addPerson('mei', 'mei@example.test', password)
  await page.evaluate(() => new Promise((resolve, reject) => {
    const open = indexedDB.open('bellyabs', 1)
    open.onerror = () => reject(open.error)
    open.onupgradeneeded = () => {
      open.result.createObjectStore('entries', { keyPath: 'id' })
      open.result.createObjectStore('favourites', { keyPath: 'id' })
      open.result.createObjectStore('preferences')
    }
    open.onsuccess = () => {
      const tx = open.result.transaction(['entries', 'favourites'], 'readwrite')
      const meal = (id, name) => ({ id, name, kind: 'food', date: '2026-12-31', time: '09:00', portion: 1, cents: 450,
        kcal: null, protein: null, carbs: null, fat: null, caffeine: null, fibre: null, sugar: null, sodium: null, source: '', note: '' })
      for (const [id, name] of [['old-1', 'Old prata'], ['old-2', 'Old congee'], ['old-3', 'Refused pie']])
        tx.objectStore('entries').put(meal(id, name))
      tx.objectStore('favourites').put(meal('old prata', 'Old prata'))
      tx.oncomplete = () => { open.result.close(); resolve() }
    }
  }))
  fake.intercept = (method, path) => method === 'POST' && path.includes('/entries') ? new Response(null, {status:503}) : undefined
  await input('Email').fill('mei@example.test')
  await input('Password').fill(password)
  await button('Sign in').click()
  await visible('The meals saved in this browser haven’t moved online yet. They’re safe here.')
  await food()
  await visible('Quick add')
  assert.ok(await button('Add entry').isEnabled())
  fake.intercept = () => undefined
  await button('Move them now').click()
  await visible('Moved 2 meals and 1 favourite from this browser.')
  await visible('Couldn’t move Refused pie. It’s still in this browser, and you can log it again.')
  await visible('Old congee')
  await layouts('moved')
  await button('Got it').click()
  await page.getByText(/Moved 2 meals/).waitFor({ state: 'detached' })
  await page.getByText('Old congee', { exact: true }).click()
  await button('Delete entry').click()
  await button('Confirm delete').click()
  await page.getByRole('dialog').waitFor({ state: 'detached' })
  await page.reload()
  await food()
  await visible('Quick add')
  await page.locator('.meals').getByText('Old prata').waitFor()
  assert.equal(await page.getByText(/Moved|Old congee/).count(), 0)
  // The project is paused and the login has run out: the copy still opens, and nobody is signed out.
  await page.evaluate(() => {
    const login = JSON.parse(localStorage.getItem('bellyabs.session'))
    login.expires_at = Math.floor(Date.now() / 1000) - 10
    localStorage.setItem('bellyabs.session', JSON.stringify(login))
  })
  fake.intercept = () => Response.json({ message: 'paused' }, { status: 540 })
  await page.reload()
  await copy.waitFor({ timeout: 15000 })
  await food()
  await page.locator('.meals').getByText('Old prata').waitFor()
  await disabled(button('Add entry'))
  fake.intercept = () => undefined
  await page.reload()
  await food()
  await visible('Quick add')
  assert.ok(await button('Add entry').isEnabled())
  await button('You').click()
  await selectFile(backup)
  fake.intercept = method => method === 'POST' ? Response.json({ message: 'Expired' }, { status: 401 }) : undefined
  await button('Restore').click()
  await signedOut()
  await page.getByRole('alert').filter({ hasText: /login has ended/i }).waitFor()
  assert.deepEqual(errors, [])
  console.log('Diary, favourites, birthday, feelings, Clinic, offline and layout checks passed.')
} finally {
  await browser?.close()
  server.kill()
  await rm(build, {recursive:true, force:true})
}
