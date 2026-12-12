// Batch the input without sending it to the speakers. No audio codecs or files.
class Capture extends AudioWorkletProcessor {
  constructor() {
    super()
    this.buffer = new Float32Array(2048)
    this.offset = 0
    this.done = false
    this.port.onmessage = () => {
      this.port.postMessage(this.buffer.slice(0, this.offset))
      this.port.postMessage(null)
      this.done = true
    }
  }

  process(inputs) {
    if (this.done) return false
    const channel = inputs[0]?.[0]
    if (channel) {
      for (let i = 0; i < channel.length; i++) {
        this.buffer[this.offset++] = channel[i]
        if (this.offset === this.buffer.length) {
          this.port.postMessage(this.buffer)
          this.offset = 0
        }
      }
    }
    return true
  }
}
registerProcessor('capture', Capture)
