/** Буфер на обычном ArrayBuffer: новые версии TypeScript не принимают Float32Array<ArrayBufferLike> в методах AnalyserNode. */
const f32 = (n: number) => new Float32Array(new ArrayBuffer(n * 4))
type F32 = ReturnType<typeof f32>

/** Анализ реального выходного сигнала (после лимитера и громкости). */
export interface StereoFrame {
  l: F32
  r: F32
  peakL: number
  peakR: number
  rmsL: number
  rmsR: number
  /** Корреляция каналов: +1 моно, 0 некоррелированы, −1 противофаза. */
  correlation: number
}

export class AudioAnalyzer {
  readonly binHz: number
  private readonly mono: AnalyserNode
  private readonly left: AnalyserNode
  private readonly right: AnalyserNode
  private readonly splitter: ChannelSplitterNode
  private readonly freq: F32
  private readonly wave: F32
  private readonly frame: StereoFrame

  constructor(ctx: AudioContext, private readonly source: AudioNode) {
    this.mono = ctx.createAnalyser()
    this.mono.fftSize = 2048
    this.mono.smoothingTimeConstant = 0.82
    this.mono.minDecibels = -90
    this.mono.maxDecibels = -10
    this.left = ctx.createAnalyser(); this.right = ctx.createAnalyser()
    for (const a of [this.left, this.right]) { a.fftSize = 1024; a.smoothingTimeConstant = 0 }
    this.splitter = ctx.createChannelSplitter(2)
    source.connect(this.mono)
    source.connect(this.splitter)
    this.splitter.connect(this.left, 0)
    this.splitter.connect(this.right, 1)
    this.binHz = ctx.sampleRate / this.mono.fftSize
    this.freq = f32(this.mono.frequencyBinCount)
    this.wave = f32(this.mono.fftSize)
    this.frame = { l: f32(1024), r: f32(1024), peakL: 0, peakR: 0, rmsL: 0, rmsR: 0, correlation: 0 }
  }

  /** Спектр в дБ (−∞ для тишины). Массив переиспользуется. */
  readSpectrum(): Float32Array { this.mono.getFloatFrequencyData(this.freq); return this.freq }

  /** Осциллограмма (моно). Массив переиспользуется. */
  readWaveform(): Float32Array { this.mono.getFloatTimeDomainData(this.wave); return this.wave }

  /** Данные L/R: уровни и корреляция. Объект переиспользуется. */
  readStereo(): StereoFrame {
    const f = this.frame
    this.left.getFloatTimeDomainData(f.l)
    this.right.getFloatTimeDomainData(f.r)
    let pl = 0, pr = 0, ll = 0, rr = 0, lr = 0
    for (let i = 0; i < f.l.length; i++) {
      const a = f.l[i], b = f.r[i]
      const aa = Math.abs(a), ab = Math.abs(b)
      if (aa > pl) pl = aa
      if (ab > pr) pr = ab
      ll += a * a; rr += b * b; lr += a * b
    }
    f.peakL = pl; f.peakR = pr
    f.rmsL = Math.sqrt(ll / f.l.length); f.rmsR = Math.sqrt(rr / f.r.length)
    f.correlation = ll + rr < 1e-9 ? 0 : lr / Math.sqrt(ll * rr + 1e-12)
    return f
  }

  dispose(): void {
    for (const n of [this.mono, this.splitter, this.left, this.right]) { try { n.disconnect() } catch { /* уже отключён */ } }
    try { this.source.disconnect(this.mono); this.source.disconnect(this.splitter) } catch { /* граф уже разобран */ }
  }
}
