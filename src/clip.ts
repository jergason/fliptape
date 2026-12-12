export const maxSeconds = 8

export type Clip = Readonly<{ samples: Float32Array; rate: number }>

export const reverse = ({ samples, rate }: Clip): Clip => ({
  samples: samples.slice().reverse(),
  rate,
})

// Look for speech in 10ms windows. Keep some air on either side for soft consonants.
export function prepare(samples: Float32Array, rate: number): Clip {
  const width = Math.round(rate / 100)
  const rms = Array.from({ length: Math.ceil(samples.length / width) }, (_, i) => {
    const window = samples.subarray(i * width, (i + 1) * width)
    return Math.sqrt(window.reduce((sum, value) => sum + value * value, 0) / window.length)
  })
  const threshold = Math.max(0.001, Math.max(...rms) * 0.04)
  const audible = rms.flatMap((value, i) => value >= threshold ? [i] : [])
  if (audible.length < 6) {
    throw new Error('Too quiet. Move closer to the mic and try again.')
  }
  const start = Math.max(0, (audible[0] - 12) * width)
  const end = (audible[audible.length - 1] + 13) * width
  const trimmed = samples.subarray(start, end)
  const peak = trimmed.reduce((max, value) => Math.max(max, Math.abs(value)), 0)
  const gain = Math.min(12, 0.94 / peak)
  return { samples: trimmed.map(value => value * gain), rate }
}
