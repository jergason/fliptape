import { test as base, expect, type Page } from '@playwright/test'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'

declare global {
  interface Window {
    streams: MediaStream[]
    playbacks: number[][]
    grant: () => void
  }
}

const types: Record<string, string> = {
  '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css',
  '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.png': 'image/png',
}

// Use a disposable origin so the offline test can stop the static server entirely.
const test = base.extend<{ site: { url: string; stop: () => void } }>({
  site: async ({}, use) => {
    const server = createServer(async (request, response) => {
      const path = request.url === '/' ? '/index.html' : request.url!
      if (!/^\/(assets\/)?[\w.-]+$/.test(path)) return response.writeHead(404).end()
      try {
        const data = await readFile('dist' + path)
        response.writeHead(200, { 'Content-Type': types[extname(path)] ?? 'text/plain' }).end(data)
      } catch {
        response.writeHead(404).end()
      }
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const stop = () => {
      server.close()
      server.closeAllConnections()
    }
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('Expected a local port')
    await use({ url: 'http://127.0.0.1:' + address.port, stop })
    if (server.listening) stop()
  },
})

// Supply a different rising tone for each microphone request. Exercise the real
// MediaStream -> AudioWorklet -> Float32 samples -> Web Audio playback pipeline.
async function openGame(page: Page, url: string) {
  await page.addInitScript(() => {
    const streams: MediaStream[] = []
    const playbacks: number[][] = []
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function(...args) {
      playbacks.push(Array.from(this.buffer!.getChannelData(0)))
      return start.apply(this, args)
    }
    Object.assign(window, { streams, playbacks })
    const getUserMedia = async () => {
      const ctx = new AudioContext()
      await ctx.resume()
      const output = ctx.createMediaStreamDestination()
      const tone = ctx.createOscillator()
      tone.frequency.value = 200 + streams.length * 200
      tone.frequency.linearRampToValueAtTime(tone.frequency.value + 400, ctx.currentTime + 1)
      tone.connect(output)
      tone.start()
      streams.push(output.stream)
      return output.stream
    }
    Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia } })
  })
  await page.goto(url)
  await expect(page.getByRole('heading', { name: 'Say a name' })).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
}

const tap = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).tap()

async function recordTake(page: Page) {
  await tap(page, 'Tap to record')
  await expect(page.locator('.time')).toHaveText(/0\.[4-9] |[1-7]\./)
  await tap(page, 'Tap to stop')
  await expect(page.locator('.time')).toHaveCount(0)
  expect(await page.evaluate(() => window.streams.every(stream => !stream.active))).toBe(true)
}

test('a full round works offline, including replays and revealing the untouched original', async ({ page, site }) => {
  const errors: Error[] = []
  page.on('pageerror', err => errors.push(err))
  await openGame(page, site.url)
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
    if (!navigator.serviceWorker.controller) await new Promise(resolve =>
      navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }))
  })
  site.stop()
  await page.reload()
  await expect(page.locator('#round')).toHaveText('Round 01')
  await tap(page, 'How to play')
  await expect(page.getByRole('dialog')).toBeVisible()
  await tap(page, 'Got it')
  await recordTake(page)
  await tap(page, 'Play backward')
  await tap(page, 'Replay backward')
  await recordTake(page)
  await expect(page.getByRole('heading', { name: 'Pass the phone' })).toBeVisible()
  await tap(page, 'I’m ready to guess')
  await expect(page.getByText('Reveal original')).toHaveCount(0)
  await tap(page, 'Play clue')
  await tap(page, 'Replay clue')
  await tap(page, 'Reveal original')
  await tap(page, 'Original')
  await tap(page, 'Clue')
  await tap(page, 'Next round')
  await expect(page.locator('#round')).toHaveText('Round 02')
  await expect(page.getByRole('heading', { name: 'Say a name' })).toBeVisible()
  const checks = await page.evaluate(() => {
    const [backward, again, clue, clueAgain, first, original, last] = window.playbacks
    const same = (a: number[], b: number[]) => a.length === b.length && a.every((x, i) => x === b[i])
    return [same(backward, again), same(first, original), same(clue, clueAgain), same(clue, last),
      !same(backward, clue), !same(backward, original), same(backward.reverse(), original)]
  })
  expect(checks).toEqual(Array(7).fill(true))
  expect(errors).toEqual([])
})

test('denied microphone access is recoverable on a small phone', async ({ page, site }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await openGame(page, site.url)
  await page.evaluate(() => {
    const fake = navigator.mediaDevices.getUserMedia
    navigator.mediaDevices.getUserMedia = async () => {
      navigator.mediaDevices.getUserMedia = fake
      throw new DOMException('Denied', 'NotAllowedError')
    }
  })
  await tap(page, 'Tap to record')
  await expect(page.getByRole('alert')).toContainText('Mic blocked')
  await recordTake(page)
  await tap(page, 'Redo name')
  await expect(page.getByRole('heading', { name: 'Say a name' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
})

test('canceling before permission resolves releases a late microphone stream', async ({ page, site }) => {
  await openGame(page, site.url)
  await page.evaluate(() => {
    const original = navigator.mediaDevices.getUserMedia
    navigator.mediaDevices.getUserMedia = () => new Promise(resolve => {
      window.grant = () => resolve(original({ audio: true }))
    })
  })
  await tap(page, 'Tap to record')
  await tap(page, 'Cancel')
  await page.evaluate(() => window.grant())
  await page.waitForFunction(() => window.streams[0]?.active === false)
  await expect(page.getByRole('button', { name: 'Tap to record' })).toBeVisible()
})

test('small screens show help from the top and the round fits in either orientation', async ({ page, site }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await openGame(page, site.url)
  await tap(page, 'How to play')
  await expect(page.locator('dialog h2')).toBeInViewport({ ratio: 1 })
  await tap(page, 'Got it')
  await recordTake(page)
  await tap(page, 'Play backward')
  await expect(page.getByText('Replay backward')).toBeVisible()
  for (const [width, height] of [[320, 568], [667, 375], [360, 640], [390, 844], [844, 390]]) {
    await page.setViewportSize({ width, height })
    await expect(page.getByText('Replay backward')).toBeInViewport({ ratio: 1 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
  }
})

test('a silent take leaves the player on the same step for a retry', async ({ page, site }) => {
  await openGame(page, site.url)
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const context = new AudioContext()
      await context.resume()
      return context.createMediaStreamDestination().stream
    }
  })
  await recordTake(page)
  await expect(page.getByRole('alert')).toContainText('Too quiet')
  await expect(page.getByRole('button', { name: 'Tap to record' })).toBeVisible()
})

test('the recording limit stops a hands-free take and releases the mic', async ({ page, site }) => {
  await openGame(page, site.url)
  await tap(page, 'Tap to record')
  await expect(page.locator('.time')).toBeVisible()
  await expect(page.getByText('Play backward')).toBeVisible({ timeout: 11000 })
  expect(await page.evaluate(() => window.streams[0].active)).toBe(false)
})
