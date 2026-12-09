/**
 * Подключение измерителя LUFS к графу. Работает без AudioWorklet (поэтому доступен и на http по локальной сети):
 * K-взвешивание — два IIRFilterNode на канал с точными коэффициентами стандарта, отсчёты читаются из длинных
 * AnalyserNode без пропусков (по времени контекста определяется, сколько новых отсчётов накопилось с прошлого опроса).
 * Если вкладка в фоне и таймер притормаживается, часть звука может не попасть в измерение.
 */
import { LufsMeter, kWeightingCoeffs, type LufsReading } from './lufs'

const N = 32768 // максимум для AnalyserNode: ≈0.68 с при 48 кГц
const INTERVAL_MS = 100
const f32 = (n: number) => new Float32Array(new ArrayBuffer(n * 4))
const EMPTY: LufsReading = { momentary: -Infinity, shortTerm: -Infinity, integrated: -Infinity, history: [] }

export class LufsAnalyzer {
  private readonly meter: LufsMeter
  private readonly nodes: AudioNode[] = []
  private readonly an: [AnalyserNode, AnalyserNode]
  private readonly bufL = f32(N)
  private readonly bufR = f32(N)
  private timer = 0
  private lastT: number | null = null
  private latest: LufsReading = EMPTY

  constructor(private readonly ctx: AudioContext, private readonly source: AudioNode) {
    this.meter = new LufsMeter(ctx.sampleRate)
    const { shelf, highpass } = kWeightingCoeffs(ctx.sampleRate)
    const splitter = ctx.createChannelSplitter(2)
    source.connect(splitter)
    this.nodes.push(splitter)
    const chain = (ch: number): AnalyserNode => {
      const s = ctx.createIIRFilter(shelf.b, shelf.a)
      const h = ctx.createIIRFilter(highpass.b, highpass.a)
      const a = ctx.createAnalyser()
      a.fftSize = N; a.smoothingTimeConstant = 0
      splitter.connect(s, ch); s.connect(h); h.connect(a)
      this.nodes.push(s, h, a)
      return a
    }
    this.an = [chain(0), chain(1)]
  }

  start(): void { if (!this.timer) this.timer = window.setInterval(() => this.tick(), INTERVAL_MS) }

  private tick(): void {
    const t = this.ctx.currentTime
    if (this.lastT === null) { this.lastT = t; return }
    let n = Math.round((t - this.lastT) * this.ctx.sampleRate)
    if (n <= 0) return // контекст приостановлен
    if (n > N) { n = N; this.lastT = t } else this.lastT += n / this.ctx.sampleRate
    this.an[0].getFloatTimeDomainData(this.bufL)
    this.an[1].getFloatTimeDomainData(this.bufR)
    this.meter.push(this.bufL.subarray(N - n), this.bufR.subarray(N - n))
    this.latest = this.meter.reading()
  }

  /** Последние показания (обновляются каждые 100 мс). */
  get reading(): LufsReading { return this.latest }

  /** Сбрасывает накопленную интегральную громкость и историю (например, при смене трека). */
  reset(): void { this.meter.reset(); this.latest = EMPTY }

  dispose(): void {
    if (this.timer) { window.clearInterval(this.timer); this.timer = 0 }
    for (const n of this.nodes) { try { n.disconnect() } catch { /* уже отключён */ } }
    try { this.source.disconnect(this.nodes[0]) } catch { /* граф уже разобран */ }
  }
}
