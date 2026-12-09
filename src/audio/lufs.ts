/**
 * Измеритель громкости по ITU-R BS.1770-4 / EBU R128: LUFS.
 * Momentary (окно 400 мс), Short-term (3 с), Integrated (весь прослушанный материал с двойным гейтом: −70 LUFS и −10 LU).
 * Здесь только расчёт (без браузера): K-взвешивание и накопление блоков. Подключение к графу — в LufsAnalyzer.ts.
 */

export interface IirCoeffs { b: [number, number, number]; a: [number, number, number] }

const OFFSET = -0.691 // калибровочная константа стандарта

/**
 * Коэффициенты K-взвешивания для частоты дискретизации fs: высокочастотная полка (голова) + ФВЧ (RLB).
 * Формулы совпадают с каноническими коэффициентами стандарта для 48 кГц и пересчитываются для других частот.
 */
export function kWeightingCoeffs(fs: number): { shelf: IirCoeffs; highpass: IirCoeffs } {
  // ступень 1: полка +4 дБ от ~1.7 кГц
  const f0 = 1681.974450955533, G = 3.999843853973347, Q = 0.7071752369554196
  const K = Math.tan((Math.PI * f0) / fs)
  const Vh = Math.pow(10, G / 20)
  const Vb = Math.pow(Vh, 0.4996667741545416)
  const a0 = 1 + K / Q + K * K
  const shelf: IirCoeffs = {
    b: [(Vh + (Vb * K) / Q + K * K) / a0, (2 * (K * K - Vh)) / a0, (Vh - (Vb * K) / Q + K * K) / a0],
    a: [1, (2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0]
  }
  // ступень 2: ФВЧ около 38 Гц
  const g0 = 38.13547087602444, Q2 = 0.5003270373238773
  const K2 = Math.tan((Math.PI * g0) / fs)
  const c0 = 1 + K2 / Q2 + K2 * K2
  const highpass: IirCoeffs = { b: [1, -2, 1], a: [1, (2 * (K2 * K2 - 1)) / c0, (1 - K2 / Q2 + K2 * K2) / c0] }
  return { shelf, highpass }
}

/** Прямая форма II: фильтр одного канала (для проверок и офлайн-расчёта; в браузере то же делают IIRFilterNode). */
export class Biquad {
  private z1 = 0
  private z2 = 0
  private readonly c: IirCoeffs
  constructor(c: IirCoeffs) { this.c = c }
  process(x: number): number {
    const { b, a } = this.c
    const y = b[0] * x + this.z1
    this.z1 = b[1] * x - a[1] * y + this.z2
    this.z2 = b[2] * x - a[2] * y
    return y
  }
}

export class KWeighting {
  private s: Biquad
  private h: Biquad
  constructor(fs: number) { const c = kWeightingCoeffs(fs); this.s = new Biquad(c.shelf); this.h = new Biquad(c.highpass) }
  process(x: number): number { return this.h.process(this.s.process(x)) }
}

export interface LufsReading {
  /** LUFS; −Infinity, пока данных недостаточно или тишина */
  momentary: number
  shortTerm: number
  integrated: number
  /** Momentary за последние ~60 с, шаг 100 мс (самое новое — в конце) */
  history: number[]
}

export const SUBBLOCK_SEC = 0.1
const HIST_MIN = -70, HIST_STEP = 0.1, HIST_BINS = 800
const HISTORY_LEN = 600

const toLufs = (energy: number): number => (energy > 0 ? OFFSET + 10 * Math.log10(energy) : -Infinity)
const fromLufs = (l: number): number => Math.pow(10, (l - OFFSET) / 10)

/**
 * Принимает уже K-взвешенные отсчёты L и R (любыми порциями) и считает громкость.
 * Блоки по 100 мс; окно 400 мс шагает по 100 мс (перекрытие 75% по стандарту).
 */
export class LufsMeter {
  private readonly size: number
  private sumL = 0
  private sumR = 0
  private count = 0
  private readonly ring = new Float64Array(30) // энергия последних 30 подблоков (3 с)
  private blocks = 0
  private readonly binEnergy = new Float64Array(HIST_BINS)
  private readonly binCount = new Uint32Array(HIST_BINS)
  private history: number[] = []

  constructor(sampleRate: number) { this.size = Math.max(1, Math.round(sampleRate * SUBBLOCK_SEC)) }

  push(l: ArrayLike<number>, r: ArrayLike<number>): void {
    const n = Math.min(l.length, r.length)
    for (let i = 0; i < n; i++) {
      this.sumL += l[i] * l[i]; this.sumR += r[i] * r[i]
      if (++this.count === this.size) { this.endSubblock((this.sumL + this.sumR) / this.size); this.sumL = 0; this.sumR = 0; this.count = 0 }
    }
  }

  private mean(last: number): number {
    const k = Math.min(last, this.blocks, this.ring.length)
    let s = 0
    for (let i = 0; i < k; i++) s += this.ring[(this.blocks - 1 - i) % this.ring.length]
    return k > 0 ? s / k : 0
  }

  private endSubblock(energy: number): void {
    this.ring[this.blocks % this.ring.length] = energy
    this.blocks++
    const m = this.blocks >= 4 ? toLufs(this.mean(4)) : -Infinity
    this.history.push(m)
    if (this.history.length > HISTORY_LEN) this.history.shift()
    if (this.blocks >= 4 && m > HIST_MIN) {
      const bin = Math.min(HIST_BINS - 1, Math.floor((m - HIST_MIN) / HIST_STEP))
      this.binEnergy[bin] += fromLufs(m); this.binCount[bin]++
    }
  }

  /** Интегральная громкость с абсолютным (−70) и относительным (−10 LU) гейтом. */
  integrated(): number {
    let e = 0, n = 0
    for (let i = 0; i < HIST_BINS; i++) { e += this.binEnergy[i]; n += this.binCount[i] }
    if (n === 0) return -Infinity
    const threshold = toLufs(e / n) - 10
    const first = Math.max(0, Math.ceil((threshold - HIST_MIN) / HIST_STEP))
    let e2 = 0, n2 = 0
    for (let i = first; i < HIST_BINS; i++) { e2 += this.binEnergy[i]; n2 += this.binCount[i] }
    return n2 > 0 ? toLufs(e2 / n2) : -Infinity
  }

  reading(): LufsReading {
    return {
      momentary: this.blocks >= 4 ? toLufs(this.mean(4)) : -Infinity,
      shortTerm: this.blocks >= 4 ? toLufs(this.mean(30)) : -Infinity,
      integrated: this.integrated(),
      history: this.history.slice()
    }
  }

  reset(): void {
    this.sumL = 0; this.sumR = 0; this.count = 0; this.blocks = 0
    this.ring.fill(0); this.binEnergy.fill(0); this.binCount.fill(0); this.history = []
  }
}

/** Текст для табло: «−14.2», «−∞» для тишины. */
export const formatLufs = (v: number): string => (Number.isFinite(v) ? v.toFixed(1).replace('-', '−') : '−∞')
