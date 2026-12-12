import '@fontsource-variable/outfit'
import '@fontsource/permanent-marker/latin-400.css'
import './style.css'
import illustration from './cassette.svg?raw'
import { type Clip, maxSeconds, reverse } from './clip.ts'
import { play, record } from './audio.ts'

const icons = {
  mic: '<rect x="8" y="2" width="8" height="13" rx="4" fill="currentColor" stroke="none"/><path d="M5 10v1a7 7 0 0 0 14 0v-1m-7 8v4m-3.5 0h7"/>',
  play: '<path d="M6 4.5Q6 2.5 8 3.5L21 11Q22.5 12 21 13L8 20.5Q6 21.5 6 19.5Z" fill="currentColor"/>',
  stop: '<rect x="5" y="5" width="14" height="14" rx="2.5" fill="currentColor"/>',
  redo: '<path d="M3 10a9 9 0 1 1 2 8M3 4v6h6"/>',
  next: '<path d="M3 12h17m-7-7 7 7-7 7"/>',
  check: '<path d="m5 12 5 5L20 7"/>',
  sound: '<path d="M3 10v4m4-8v12m5-15v18m5-14v10m4-7v4"/>',
  close: '<path d="m6 6 12 12m0-12L6 18"/>',
}

const icon = (name: keyof typeof icons) =>
  `<svg viewBox="0 0 24 24" aria-hidden="true">${icons[name]}</svg>`

const get = <T extends Element = HTMLElement>(selector: string) => document.querySelector<T>(selector)!
get('.art').innerHTML = illustration

const controls = get('#controls')
const status = get('#status')
const error = get('#error')
const instructions = get<HTMLDialogElement>('#instructions')
const steps = document.querySelectorAll('.steps li')

type NameTake = { original: Clip; backward: Clip }
type BothTakes = NameTake & { clue: Clip }
type Stage =
  | { step: 'name' }
  | ({ step: 'listen' | 'mimic' } & NameTake)
  | ({ step: 'pass' | 'guess' | 'heard' | 'reveal' } & BothTakes)

type Activity =
  | { kind: 'waiting' }
  | { kind: 'recording'; stop: () => void }
  | { kind: 'playing'; label: string }

const prompts = {
  name:   [1, 'Say a name', 'Pick a name you both know. Make sure the guesser can’t hear you!'],
  listen: [2, 'Listen backward', 'Hear the name in reverse. You’ll copy the sound next.'],
  mimic:  [2, 'Mimic the sound', 'Record yourself saying the name backward, just like you heard it.'],
  pass:   [3, 'Pass the phone', 'Hand the phone to the guesser. Keep the name a secret!'],
  guess:  [3, 'Guess the name', 'You’ll hear the imitation in reverse. What name does it sound like?'],
  heard:  [3, 'Guess the name', 'Say your guess out loud, then reveal the original recording.'],
  reveal: [3, 'Did you get it?', 'Compare the original with the clue, then swap roles for the next round.'],
} as const

let round = 1
let stage: Stage = { step: 'name' }
let activity: Activity | undefined
let pending: AbortController | undefined

const heights = [5, 8, 15, 10, 24, 36, 19, 12, 29, 48, 65, 38, 23, 34, 49, 26, 15, 9]
const waveform = `<span aria-hidden="true" class="wave">${heights.map((h, i) =>
  `<i style="--height:${h}%;--delay:${-i * 109}ms"></i>`).join('')}</span>`

function button(className: string, html: string, onClick: () => void) {
  const el = document.createElement('button')
  el.className = className
  el.innerHTML = html
  el.onclick = onClick
  controls.append(el)
  return el
}

function transport(symbol: keyof typeof icons, label: string, action: () => void) {
  const el = button('transport', `
    <span class="track">${waveform}<span class="disc">${icon(symbol)}</span>${waveform}</span>
    <span class="caption">${label}</span>`, action)
  el.setAttribute('aria-label', label)
}

const secondary = (symbol: keyof typeof icons, label: string, action: () => void) =>
  button('secondary', icon(symbol) + label, action)

function meter(level: number, time?: number) {
  controls.style.setProperty('--level', level.toFixed(2))
  if (time !== undefined && activity?.kind === 'recording') {
    get('.time').textContent = `${time.toFixed(1)} / ${maxSeconds}s`
  }
}

function cancel() {
  pending?.abort()
  pending = undefined
  activity = undefined
  render()
}

function move(next: Stage) {
  stage = next
  error.textContent = ''
  render()
}

async function run<T>(busy: Activity, task: (signal: AbortSignal) => Promise<T>, done: (result: T) => void) {
  const controller = new AbortController()
  pending = controller
  activity = busy
  error.textContent = ''
  render()
  try {
    const result = await task(controller.signal)
    if (controller.signal.aborted) return
    pending = undefined
    activity = undefined
    done(result)
  } catch (err) {
    if (controller.signal.aborted) return
    pending = undefined
    activity = undefined
    error.textContent = err instanceof Error && !(err instanceof DOMException)
      ? err.message : 'Audio unavailable. Check your sound settings and try again.'
    render()
    error.scrollIntoView({ block: 'nearest' })
  } finally {
    controller.abort()
  }
}

function capture(current: Extract<Stage, { step: 'name' | 'listen' | 'mimic' }>) {
  run({ kind: 'waiting' }, signal => record(signal, stop => {
    activity = { kind: 'recording', stop }
    render()
  }, meter), clip => {
    if (current.step === 'name') move({ step: 'listen', original: clip, backward: reverse(clip) })
    else move({ ...current, step: 'pass', clue: reverse(clip) })
  })
}

function listen(clip: Clip, label: string, after: Stage = stage) {
  run({ kind: 'playing', label }, signal => play(clip, signal, meter), () => move(after))
}

function actions(current: Stage) {
  switch (current.step) {
    case 'name':
      transport('mic', 'Tap to record', () => capture(current))
      break
    case 'listen':
      transport('play', 'Play backward', () => listen(current.backward, 'Playing backward', { ...current, step: 'mimic' }))
      secondary('redo', 'Redo name', () => move({ step: 'name' }))
      break
    case 'mimic':
      transport('mic', 'Tap to record', () => capture(current))
      secondary('play', 'Replay backward', () => listen(current.backward, 'Playing backward'))
      secondary('redo', 'Redo name', () => move({ step: 'name' }))
      break
    case 'pass':
      button('cta', 'I’m ready to guess' + icon('next'), () => move({ ...current, step: 'guess' }))
      secondary('redo', 'Redo imitation', () => move({ step: 'mimic', original: current.original, backward: current.backward }))
      break
    case 'guess':
    case 'heard':
      transport('play', current.step === 'guess' ? 'Play clue' : 'Replay clue',
        () => listen(current.clue, 'Playing clue', { ...current, step: 'heard' }))
      if (current.step === 'heard') {
        secondary('sound', 'Reveal original', () => {
          stage = { ...current, step: 'reveal' }
          listen(current.original, 'Playing original')
        })
      }
      break
    case 'reveal':
      button('cta', 'Next round' + icon('next'), () => {
        round += 1
        move({ step: 'name' })
      })
      secondary('play', 'Original', () => listen(current.original, 'Playing original'))
      secondary('play', 'Clue', () => listen(current.clue, 'Playing clue'))
  }
}

function render() {
  const refocus = controls.contains(document.activeElement)
  const [step, title, hint] = prompts[stage.step]
  if (get('h1').textContent !== title) get('h1').textContent = title
  if (get('.prompt p').textContent !== hint) get('.prompt p').textContent = hint
  get('#round').textContent = 'Round ' + String(round).padStart(2, '0')
  get('#side').textContent = step === 1 || stage.step === 'reveal' ? 'A' : 'B'
  steps.forEach((el, i) => {
    if (i + 1 === step) el.setAttribute('aria-current', 'step')
    else el.removeAttribute('aria-current')
    el.classList.toggle('complete', i + 1 < step)
    el.firstElementChild!.innerHTML = i + 1 < step ? icon('check') : String(i + 1)
  })
  controls.replaceChildren()
  controls.style.setProperty('--level', '0')
  document.body.dataset.mode = activity?.kind ?? 'idle'
  status.textContent = ''
  switch (activity?.kind) {
    case 'waiting':
      status.textContent = 'Waiting for microphone access.'
      transport('close', 'Cancel', cancel)
      controls.insertAdjacentHTML('beforeend', '<p>Waiting for microphone…</p>')
      break
    case 'recording':
      status.textContent = `Recording. Stops after ${maxSeconds} seconds.`
      transport('stop', 'Tap to stop', activity.stop)
      controls.insertAdjacentHTML('beforeend', '<p class="time" aria-hidden="true">0.0 / 8s</p>')
      break
    case 'playing':
      status.textContent = activity.label
      transport('stop', 'Stop playback', cancel)
      controls.insertAdjacentHTML('beforeend', `<p>${activity.label}…</p>`)
      break
    default:
      actions(stage)
  }
  if (refocus) controls.querySelector('button')?.focus({ preventScroll: true })
}

get('#help').onclick = () => {
  if (pending) cancel()
  instructions.showModal()
  instructions.scrollTop = 0
}
instructions.onclick = event => {
  if (event.target === instructions) instructions.close()
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden && pending) cancel()
})
window.addEventListener('pagehide', () => {
  if (pending) cancel()
})
render()

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => {
    // Private browsing may disable the offline cache. The game still works online.
  })
}
