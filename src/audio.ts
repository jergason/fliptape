import worklet from './capture.js?raw'
import { type Clip, maxSeconds, prepare } from './clip.ts'

let context: AudioContext | undefined
let moduleReady: Promise<void> | undefined

// Keep the processor in the application bundle so recording never needs a network fetch.
async function installCapture(audio: AudioContext) {
  const url = URL.createObjectURL(new Blob([worklet], { type: 'text/javascript' }))
  try {
    await audio.audioWorklet.addModule(url)
  } finally {
    URL.revokeObjectURL(url)
  }
}

function unlock() {
  if (!window.isSecureContext) throw new Error('Open the game over HTTPS or on localhost to use the mic.')
  if (!window.AudioContext) throw new Error('Try a browser with Web Audio support.')
  context ??= new AudioContext()
  const audio = context
  return audio.resume().then(() => audio)
}

async function microphone(signal: AbortSignal) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('Open in Safari or Chrome to use your mic.')
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 } })
    const release = () => stream.getTracks().forEach(track => track.stop())
    if (signal.aborted) release()
    else signal.addEventListener('abort', release, { once: true })
    return stream
  } catch (error) {
    if (error instanceof DOMException && error.name === 'NotAllowedError') {
      throw new Error('Mic blocked. Allow microphone access in site settings, then try again.')
    }
    throw new Error('Can’t use the mic. Check your input device and try again.')
  }
}

export async function record(
  signal: AbortSignal,
  started: (stop: () => void) => void,
  update: (level: number, seconds: number) => void,
): Promise<Clip> {
  const [audio, stream] = await Promise.all([unlock(), microphone(signal)])
  signal.throwIfAborted()
  if (!audio.audioWorklet) throw new Error('Update your browser to record audio.')
  moduleReady ??= installCapture(audio).catch(error => {
    moduleReady = undefined
    throw error
  })
  await moduleReady
  signal.throwIfAborted()

  const source = audio.createMediaStreamSource(stream)
  const node = new AudioWorkletNode(audio, 'capture', { channelCount: 1, channelCountMode: 'explicit' })
  const rate = audio.sampleRate
  const samples = new Float32Array(rate * maxSeconds)
  let count = 0
  let stopping = false
  let timer: number | undefined

  try {
    await new Promise<void>((resolve, reject) => {
      const interrupt = () => reject(new Error('Recording interrupted. Tap the mic to try again.'))
      signal.addEventListener('abort', interrupt, { once: true })
      stream.getAudioTracks()[0].onended = interrupt
      node.onprocessorerror = interrupt
      const stop = () => {
        if (stopping) return
        stopping = true
        node.port.postMessage('stop')
        window.clearTimeout(timer)
        timer = window.setTimeout(interrupt, 1500)
      }
      node.port.onmessage = ({ data }: MessageEvent<Float32Array | null>) => {
        if (data === null) return resolve()
        const block = data.subarray(0, samples.length - count)
        samples.set(block, count)
        count += block.length
        const peak = block.reduce((max, sample) => Math.max(max, Math.abs(sample)), 0)
        update(Math.min(1, Math.sqrt(peak * 4)), count / rate)
        if (count === samples.length) stop()
      }
      source.connect(node).connect(audio.destination)
      timer = window.setTimeout(stop, maxSeconds * 1000 + 300)
      started(stop)
    })
    return prepare(samples.subarray(0, count), rate)
  } finally {
    window.clearTimeout(timer)
    node.port.close()
    source.disconnect()
    node.disconnect()
  }
}

export async function play(clip: Clip, signal: AbortSignal, update: (level: number) => void) {
  const audio = await unlock()
  signal.throwIfAborted()
  const source = audio.createBufferSource()
  const buffer = audio.createBuffer(1, clip.samples.length, clip.rate)
  buffer.getChannelData(0).set(clip.samples)
  source.buffer = buffer
  source.connect(audio.destination)
  const start = audio.currentTime
  const frame = window.setInterval(() => {
    const index = Math.floor((audio.currentTime - start) * clip.rate)
    const block = clip.samples.subarray(index, index + Math.floor(clip.rate / 25))
    update(Math.min(1, block.reduce((max, sample) => Math.max(max, Math.abs(sample)), 0) * 2))
  }, 40)
  try {
    await new Promise<void>(resolve => {
      source.onended = () => resolve()
      source.start()
      signal.addEventListener('abort', () => {
        source.stop()
        resolve()
      }, { once: true })
    })
  } finally {
    window.clearInterval(frame)
    source.disconnect()
  }
}
