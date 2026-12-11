// End-to-end smoke test for Black Web. Build must already exist in dist/.
import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'

const port = 4300 + Math.floor(Math.random() * 500)
const url = `http://127.0.0.1:${port}/`
const out = process.env.SHOTS_DIR ?? 'shots'
mkdirSync(out, { recursive: true })

const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', String(port), '--strictPort', '--host', '127.0.0.1'], { stdio: 'ignore' })
let browser
const guard = setTimeout(() => fail('timed out'), 120_000)

function cleanup() {
  clearTimeout(guard)
  try { server.kill('SIGTERM') } catch {}
}
async function fail(message) {
  console.error(`smoke: FAIL — ${message}`)
  await browser?.close().catch(() => {})
  cleanup()
  process.exit(1)
}
async function waitForServer() {
  for (let i = 0; i < 60; i += 1) {
    try {
      if ((await fetch(url)).ok) return
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 250))
  }
  throw new Error('preview server did not start')
}
async function openGame(context) {
  const errors = []
  const page = await context.newPage()
  page.on('console', message => message.type() === 'error' && errors.push(message.text()))
  page.on('pageerror', error => errors.push(String(error)))
  page.on('response', response => response.status() >= 400 && errors.push(`HTTP ${response.status()} ${response.url()}`))
  await page.goto(url)
  await page.waitForSelector('[data-screen="title"].is-active', { timeout: 30_000 })
  await page.evaluate(async () => {
    await document.fonts.ready
    const family = getComputedStyle(document.querySelector('.logo-text')).fontFamily
    if (!family.includes('ManusCC0')) throw new Error(`Unexpected game font: ${family}`)
    if (![...document.fonts].some(face => face.family.replaceAll('"', '').replaceAll("'", '') === 'ManusCC0' && face.status === 'loaded')) {
      throw new Error('Bundled ManusCC0 font did not load')
    }
  })
  await page.waitForTimeout(400)
  return { page, errors }
}
const state = page => page.evaluate(() => {
  const { game } = window.__game
  const p = game['player'].root.position
  return { mode: game.mode, run: game.run, pos: { x: p.x, y: p.y, z: p.z }, fov: game['cam'].camera.fov }
})
const waitForSimulation = (page, elapsed, ms) => page.waitForFunction(({ elapsed, ms }) => {
  const { game } = window.__game
  return game.mode !== 'playing' || game.run.elapsed >= elapsed + ms / 1000
}, { elapsed, ms }, { timeout: 10_000 })
async function holdKey(page, key, ms) {
  const before = await state(page)
  await page.keyboard.down(key)
  try { await waitForSimulation(page, before.run.elapsed, ms) } finally { await page.keyboard.up(key) }
  await page.waitForTimeout(120)
  return { before, after: await state(page) }
}
async function assertHudLayout(page, label) {
  const issues = await page.evaluate(() => {
    const vw = innerWidth, vh = innerHeight
    const selectors = ['.hud-top-left', '.hud-top-center', '.hud-top-right', '.hud-bottom-right', '.crosshair', '.touch-jump', '.touch-dash']
    const visible = selectors.map(sel => [sel, document.querySelector(sel)]).filter(([, el]) => el && getComputedStyle(el).display !== 'none')
    const problems = []
    for (const [sel, el] of visible) {
      const r = el.getBoundingClientRect()
      if (r.left < -1 || r.top < -1 || r.right > vw + 1 || r.bottom > vh + 1) problems.push(`${sel} clipped`)
    }
    return problems
  })
  if (issues.length) throw new Error(`${label} HUD layout failed: ${issues.join(', ')}`)
}
async function verifyTouchDrag(page) {
  const before = await state(page)
  const cdp = await page.context().newCDPSession(page)
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 92, y: 620, id: 1 }] })
    await page.waitForSelector('.touch-stick.is-active', { timeout: 2_000 })
    for (let step = 1; step <= 4; step += 1) {
      const t = step / 4
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 92, y: 620 - 70 * t, id: 1 }] })
      await page.waitForTimeout(40)
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await page.waitForFunction(() => !document.querySelector('.touch-stick')?.classList.contains('is-active'), null, { timeout: 2_000 })
  } finally { await cdp.detach() }
  const after = await state(page)
  const moved = Math.hypot(after.pos.x - before.pos.x, after.pos.z - before.pos.z)
  if (moved < 0.5) throw new Error(`touch drag barely moved player (${moved.toFixed(2)} m)`)
  console.log(`smoke: touch drag moved ${moved.toFixed(1)} m`)
}

try {
  await waitForServer()
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium', args: ['--ignore-gpu-blocklist', '--enable-gpu', '--enable-unsafe-swiftshader', '--no-sandbox'] })

  const desktop = await browser.newContext({ viewport: { width: 1280, height: 720 }, locale: 'en-US' })
  const { page, errors } = await openGame(desktop)
  await page.screenshot({ path: `${out}/01-title.png` })
  await page.click('[data-action="play"]')
  await page.waitForSelector('[data-screen="hud"].is-active')
  const initial = await state(page)
  await assertHudLayout(page, 'desktop')

  const walk = await holdKey(page, 'KeyW', 600)
  const moved = Math.hypot(walk.after.pos.x - walk.before.pos.x, walk.after.pos.z - walk.before.pos.z)
  if (moved < 1.5) throw new Error(`W movement too small (${moved.toFixed(2)} m)`)
  if (!(walk.after.run.timeLeft < initial.run.timeLeft)) throw new Error('clock did not run')
  console.log(`smoke: movement ok — ${moved.toFixed(1)} m`)

  const ammoBefore = (await state(page)).run.ammo
  await page.evaluate(() => {
    const { game, input } = window.__game
    input.setTouchButton('fire', true)
    input.update(1 / 60)
    game.step(1 / 60)
    input.setTouchButton('fire', false)
  })
  const ammoAfter = (await state(page)).run.ammo
  if (ammoAfter !== ammoBefore - 1) throw new Error(`fire did not consume ammo (${ammoBefore} -> ${ammoAfter})`)
  await page.evaluate(() => {
    const { game, input } = window.__game
    input.setTouchButton('reload', true)
    input.update(1 / 60)
    game.step(1 / 60)
    input.setTouchButton('reload', false)
  })
  await page.waitForTimeout(1_300)
  if ((await state(page)).run.ammo <= ammoAfter) throw new Error('reload did not refill ammo')
  console.log(`smoke: fire/reload ok — ammo ${ammoAfter} -> ${(await state(page)).run.ammo}`)

  await page.keyboard.press('Escape')
  await page.waitForSelector('[data-screen="pause"].is-active')
  await page.click('[data-screen="pause"] [data-action="settings"]')
  await page.waitForSelector('[data-screen="settings"].is-active')
  await page.screenshot({ path: `${out}/02-settings.png` })
  await page.click('[data-screen="settings"].is-active [data-action="back"]')
  await page.waitForSelector('[data-screen="pause"].is-active')
  if ((await state(page)).mode !== 'paused') throw new Error('settings Escape unexpectedly resumed the run')
  await page.click('[data-screen="pause"].is-active [data-action="resume"]')
  await page.waitForSelector('[data-screen="hud"].is-active')

  await page.evaluate(() => {
    const { game } = window.__game
    for (const enemy of game['enemies']) { enemy.alive = false; enemy.root.visible = false }
    game.run = { ...game.run, collected: game.run.total }
    game['player'].teleport(game['world'].objective)
    game.step(1 / 60)
  })
  await page.waitForSelector('[data-screen="results"].is-active', { timeout: 5_000 })
  await page.screenshot({ path: `${out}/03-results.png` })
  if ((await state(page)).run.phase !== 'won') throw new Error('expected won result')
  console.log('smoke: pause/settings/results ok')
  if (errors.length) throw new Error(`desktop console errors:\n  ${errors.join('\n  ')}`)
  await desktop.close()

  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'en-US' })
  const mobile = await openGame(phone)
  await mobile.page.tap('[data-action="play"]')
  await mobile.page.waitForSelector('[data-screen="hud"].is-active')
  const phoneState = await state(mobile.page)
  if (!(phoneState.fov > 74)) throw new Error(`portrait FOV was not widened (${phoneState.fov.toFixed(1)}°)`)
  await assertHudLayout(mobile.page, 'portrait')
  await verifyTouchDrag(mobile.page)
  await mobile.page.tap('.hud-pause')
  await mobile.page.waitForSelector('[data-screen="pause"].is-active')
  await mobile.page.screenshot({ path: `${out}/04-phone.png` })
  if (mobile.errors.length) throw new Error(`mobile console errors:\n  ${mobile.errors.join('\n  ')}`)
  await phone.close()

  await browser.close()
  cleanup()
  console.log(`smoke: OK — screenshots in ${out}/`)
} catch (error) {
  await fail(error?.message ?? String(error))
}
