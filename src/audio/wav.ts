/** Minimal RIFF writer: 24-bit PCM for exports, 32-bit float for lossless project files. */
export function encodeWav(channels: Float32Array[], sampleRate: number, format: 'pcm24' | 'float32' = 'pcm24'): Uint8Array<ArrayBuffer> {
  const bytes = format === 'pcm24' ? 3 : 4, n = channels[0].length, nc = channels.length
  const data = n * nc * bytes
  const buf = new ArrayBuffer(44 + data + (data & 1)), v = new DataView(buf)
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)) }
  str(0, 'RIFF'); v.setUint32(4, buf.byteLength - 8, true); str(8, 'WAVEfmt '); v.setUint32(16, 16, true)
  v.setUint16(20, format === 'pcm24' ? 1 : 3, true); v.setUint16(22, nc, true); v.setUint32(24, sampleRate, true)
  v.setUint32(28, sampleRate * nc * bytes, true); v.setUint16(32, nc * bytes, true); v.setUint16(34, bytes * 8, true)
  str(36, 'data'); v.setUint32(40, data, true)
  let o = 44
  for (let i = 0; i < n; i++) for (let c = 0; c < nc; c++) {
    if (format === 'float32') { v.setFloat32(o, channels[c][i], true); o += 4; continue }
    const s = Math.round(Math.max(-1, Math.min(1, channels[c][i])) * 8388607)
    v.setUint8(o, s & 255); v.setUint8(o + 1, (s >> 8) & 255); v.setUint8(o + 2, (s >> 16) & 255); o += 3
  }
  return new Uint8Array(buf)
}

/** Reads back the float32 files written above. */
export function decodeFloatWav(b: Uint8Array): { channels: Float32Array[]; sampleRate: number } {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  if (b.length < 44 || v.getUint16(20, true) !== 3) throw new Error('Unexpected sample format in project file')
  const nc = v.getUint16(22, true), sampleRate = v.getUint32(24, true)
  const n = Math.floor(Math.min(v.getUint32(40, true), b.length - 44) / (4 * nc))
  if (!nc || !n) throw new Error('Empty sample in project file')
  const channels = Array.from({ length: nc }, () => new Float32Array(n))
  for (let i = 0; i < n; i++) for (let c = 0; c < nc; c++) channels[c][i] = v.getFloat32(44 + (i * nc + c) * 4, true)
  return { channels, sampleRate }
}
