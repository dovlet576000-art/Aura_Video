import type { StereoFrame } from '@/audio/AudioAnalyzer'

const C = { text: 'rgba(255,255,255,0.35)', grid: 'rgba(255,255,255,0.07)', em: 'rgb(52,211,153)', emDeep: 'rgb(6,78,59)', amber: '#fbbf24', red: '#f87171', bg: '13,16,15', row: 'rgba(255,255,255,0.06)', mark: '#fff' }

/** Акцентные цвета холстов следуют теме интерфейса. */
const paletteListeners = new Set<() => void>()
export function setPalette(p: { main: string; deep: string; bg: string; text: string; grid: string; row: string; mark: string }): void {
  C.em = p.main; C.emDeep = p.deep; C.bg = p.bg; C.text = p.text; C.grid = p.grid; C.row = p.row; C.mark = p.mark
  paletteListeners.forEach(f => f())
}
/** Статичные графики (АЧХ) перерисовываются при смене темы. */
export function subscribePalette(cb: () => void): () => void { paletteListeners.add(cb); return () => { paletteListeners.delete(cb) } }
const F_MIN = 30, F_MAX = 18000, BARS = 72, DB_MIN = -90, DB_RANGE = 80

export function drawSpectrum(ctx: CanvasRenderingContext2D, w: number, h: number, freq: Float32Array | null, binHz: number): void {
  ctx.clearRect(0, 0, w, h)
  const pad = 16
  const gh = h - pad
  ctx.fillStyle = C.text; ctx.font = '10px system-ui'; ctx.textAlign = 'center'
  for (const f of [100, 1000, 10000]) {
    const x = (Math.log(f / F_MIN) / Math.log(F_MAX / F_MIN)) * w
    ctx.fillStyle = C.grid; ctx.fillRect(x, 0, 1, gh)
    ctx.fillStyle = C.text; ctx.fillText(f >= 1000 ? `${f / 1000}k` : `${f}`, x, h - 3)
  }
  const grad = ctx.createLinearGradient(0, gh, 0, 0)
  grad.addColorStop(0, C.emDeep); grad.addColorStop(1, C.em)
  ctx.fillStyle = grad
  const bw = w / BARS
  for (let b = 0; b < BARS; b++) {
    let norm = 0
    if (freq) {
      const f0 = F_MIN * Math.pow(F_MAX / F_MIN, b / BARS)
      const f1 = F_MIN * Math.pow(F_MAX / F_MIN, (b + 1) / BARS)
      const i0 = Math.max(1, Math.floor(f0 / binHz))
      const i1 = Math.min(freq.length - 1, Math.max(i0, Math.ceil(f1 / binHz)))
      let db = -140
      for (let i = i0; i <= i1; i++) if (freq[i] > db) db = freq[i]
      norm = Math.min(Math.max((db - DB_MIN) / DB_RANGE, 0), 1)
    }
    const bh = Math.max(1.5, norm * gh)
    ctx.fillRect(b * bw + 1, gh - bh, Math.max(bw - 2, 1), bh)
  }
}

export function drawWaveform(ctx: CanvasRenderingContext2D, w: number, h: number, wave: Float32Array | null): void {
  ctx.clearRect(0, 0, w, h)
  const mid = h / 2
  ctx.fillStyle = C.grid; ctx.fillRect(0, mid, w, 1)
  ctx.strokeStyle = C.em; ctx.lineWidth = 1.5; ctx.beginPath()
  for (let x = 0; x < w; x++) {
    const v = wave ? wave[Math.floor((x / w) * (wave.length - 1))] : 0
    const y = mid - Math.max(-1, Math.min(1, v)) * mid * 0.95
    if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y)
  }
  ctx.stroke()
}

export interface MeterState { holdL: number; holdR: number; tL: number; tR: number }
const toDb = (x: number) => 20 * Math.log10(Math.max(x, 1e-6))
const pos = (db: number) => Math.min(Math.max((db + 60) / 60, 0), 1)

export function drawMeters(ctx: CanvasRenderingContext2D, w: number, h: number, f: StereoFrame | null, st: MeterState, now: number): void {
  ctx.clearRect(0, 0, w, h)
  const labelW = 14, barW = w - labelW
  const rows: [string, number, number, 'holdL' | 'holdR', 'tL' | 'tR'][] = [
    ['L', f ? toDb(f.rmsL) : -90, f ? toDb(f.peakL) : -90, 'holdL', 'tL'],
    ['R', f ? toDb(f.rmsR) : -90, f ? toDb(f.peakR) : -90, 'holdR', 'tR']
  ]
  const rowH = (h - 6) / 2
  const grad = ctx.createLinearGradient(labelW, 0, w, 0)
  grad.addColorStop(0, C.em); grad.addColorStop(0.75, C.em); grad.addColorStop(0.9, C.amber); grad.addColorStop(1, C.red)
  rows.forEach(([name, rms, peak, hk, tk], i) => {
    const y = i * (rowH + 6)
    if (peak >= st[hk] || now - st[tk] > 1200) { st[hk] = peak; st[tk] = now } // удержание пика 1.2 с
    ctx.fillStyle = C.text; ctx.font = '10px system-ui'; ctx.textAlign = 'left'; ctx.fillText(name, 0, y + rowH - 2)
    ctx.fillStyle = C.row; ctx.fillRect(labelW, y, barW, rowH)
    ctx.fillStyle = grad; ctx.fillRect(labelW, y, barW * pos(rms), rowH)
    ctx.fillStyle = C.mark; ctx.fillRect(labelW + barW * pos(st[hk]) - 1.5, y, 2, rowH)
  })
}

/** Гониометр: L/R → M/S (повёрнутые оси), точки — реальные отсчёты выхода. */
export function drawGoniometer(ctx: CanvasRenderingContext2D, w: number, h: number, f: StereoFrame | null): void {
  ctx.fillStyle = `rgba(${C.bg},0.28)`; ctx.fillRect(0, 0, w, h)
  const cx = w / 2, cy = h / 2, r = Math.min(w, h) / 2 - 4
  ctx.strokeStyle = C.grid; ctx.lineWidth = 1
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.moveTo(cx, cy - r); ctx.lineTo(cx, cy + r); ctx.moveTo(cx - r, cy); ctx.lineTo(cx + r, cy); ctx.stroke()
  if (!f) return
  ctx.fillStyle = C.em
  for (let i = 0; i < f.l.length; i += 2) {
    const side = f.l[i] - f.r[i], mid = f.l[i] + f.r[i]
    const x = cx + Math.max(-1, Math.min(1, side * Math.SQRT1_2 * 1.6)) * r
    const y = cy - Math.max(-1, Math.min(1, mid * Math.SQRT1_2 * 1.6)) * r
    ctx.fillRect(x - 0.75, y - 0.75, 1.5, 1.5)
  }
}

/** Тонкие вертикальные полосы по краям обложки (реальный спектр). k=0 у обложки — там басы. */
export function drawSideBars(ctx: CanvasRenderingContext2D, w: number, h: number, freq: Float32Array | null, binHz: number, mirror: boolean): void {
  ctx.clearRect(0, 0, w, h)
  const step = 5
  const bars = Math.max(1, Math.floor(w / step))
  const mid = h / 2
  ctx.fillStyle = C.em
  for (let k = 0; k < bars; k++) {
    let norm = 0
    if (freq) {
      const f0 = 40 * Math.pow(9000 / 40, k / bars)
      const f1 = 40 * Math.pow(9000 / 40, (k + 1) / bars)
      const i0 = Math.max(1, Math.floor(f0 / binHz))
      const i1 = Math.min(freq.length - 1, Math.max(i0, Math.ceil(f1 / binHz)))
      let db = -140
      for (let i = i0; i <= i1; i++) if (freq[i] > db) db = freq[i]
      norm = Math.min(Math.max((db - DB_MIN) / DB_RANGE, 0), 1)
    }
    const bh = Math.max(3, norm * h * 0.9)
    const x = mirror ? w - (k + 1) * step + 1 : k * step + 1
    ctx.globalAlpha = 0.25 + 0.75 * norm
    ctx.fillRect(x, mid - bh / 2, 2, bh)
  }
  ctx.globalAlpha = 1
}

// ---------------------------------------------------------------- АЧХ эквалайзера
export const RESP = { padL: 34, padR: 10, padT: 10, padB: 18, fMin: 20, fMax: 20000, minRange: 12, maxRange: 36 }
const respX = (f: number, w: number) => RESP.padL + (Math.log(f / RESP.fMin) / Math.log(RESP.fMax / RESP.fMin)) * (w - RESP.padL - RESP.padR)
const respY = (db: number, range: number, h: number) => RESP.padT + (1 - (db + range) / (2 * range)) * (h - RESP.padT - RESP.padB)
export const respBandX = respX
export const respGainY = respY
/** Обратное преобразование: положение по вертикали → дБ. */
export const respYToDb = (y: number, range: number, h: number): number => (1 - (y - RESP.padT) / (h - RESP.padT - RESP.padB)) * 2 * range - range
/** Масштаб по вертикали: ±12 дБ, а при сложении соседних полос — шире (шаг 6 дБ). */
export function respRange(curveDb: ArrayLike<number>): number {
  let m = 0
  for (let i = 0; i < curveDb.length; i++) m = Math.max(m, Math.abs(curveDb[i]))
  return Math.min(RESP.maxRange, Math.max(RESP.minRange, Math.ceil(m / 6) * 6))
}

/** Кривая АЧХ (curveDb по логарифмической сетке freqs) и маркеры полос (bandFreqs / gains). */
export function drawResponse(ctx: CanvasRenderingContext2D, w: number, h: number, freqs: number[], curveDb: ArrayLike<number>, range: number, bandFreqs: number[], gains: number[], active: number | null, dim: boolean): void {
  ctx.clearRect(0, 0, w, h)
  const right = w - RESP.padR, zero = respY(0, range, h)
  ctx.font = '10px system-ui'
  // горизонтальная сетка по 6 дБ
  ctx.textAlign = 'right'
  for (let db = -range; db <= range; db += 6) {
    const y = respY(db, range, h)
    ctx.fillStyle = db === 0 ? C.text : C.grid; ctx.fillRect(RESP.padL, y, right - RESP.padL, db === 0 ? 1.5 : 1)
    ctx.fillStyle = C.text; ctx.fillText(`${db > 0 ? '+' : ''}${db}`, RESP.padL - 5, y + 3)
  }
  // вертикальная сетка по частотам
  ctx.textAlign = 'center'
  for (const f of [50, 100, 200, 500, 1000, 2000, 5000, 10000]) {
    const x = respX(f, w)
    ctx.fillStyle = C.grid; ctx.fillRect(x, RESP.padT, 1, h - RESP.padT - RESP.padB)
    ctx.fillStyle = C.text; ctx.fillText(f >= 1000 ? `${f / 1000}k` : `${f}`, x, h - 4)
  }
  ctx.globalAlpha = dim ? 0.35 : 1
  // заливка между кривой и нулём
  const grad = ctx.createLinearGradient(0, RESP.padT, 0, h - RESP.padB)
  grad.addColorStop(0, C.em); grad.addColorStop(0.5, `rgba(${C.bg},0)`); grad.addColorStop(1, C.em)
  ctx.beginPath(); ctx.moveTo(respX(freqs[0], w), zero)
  freqs.forEach((f, i) => ctx.lineTo(respX(f, w), respY(Math.max(-range, Math.min(range, curveDb[i])), range, h)))
  ctx.lineTo(respX(freqs[freqs.length - 1], w), zero); ctx.closePath()
  ctx.globalAlpha = dim ? 0.08 : 0.22; ctx.fillStyle = grad; ctx.fill()
  ctx.globalAlpha = dim ? 0.35 : 1
  ctx.beginPath()
  freqs.forEach((f, i) => { const x = respX(f, w), y = respY(Math.max(-range, Math.min(range, curveDb[i])), range, h); if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y) })
  ctx.strokeStyle = C.em; ctx.lineWidth = 2; ctx.lineJoin = 'round'; ctx.stroke()
  // маркеры полос: их можно тянуть
  bandFreqs.forEach((f, i) => {
    const x = respX(f, w), y = respY(gains[i] ?? 0, range, h)
    ctx.beginPath(); ctx.arc(x, y, i === active ? 6 : 4, 0, Math.PI * 2)
    ctx.fillStyle = i === active ? C.mark : C.em; ctx.fill()
    ctx.lineWidth = 1.5; ctx.strokeStyle = `rgb(${C.bg})`; ctx.stroke()
  })
  ctx.globalAlpha = 1
}

// ---------------------------------------------------------------- спектрограмма
export interface SpectrogramState {
  /** накопленное время для прокрутки, доли пикселя */
  acc: number
  last: number
  rowBins: Int32Array | null
  rowKey: string
  lut: Uint8ClampedArray | null
  lutKey: string
  col: ImageData | null
}
export const newSpectrogramState = (): SpectrogramState => ({ acc: 0, last: 0, rowBins: null, rowKey: '', lut: null, lutKey: '', col: null })
const SG_F_MIN = 30, SG_F_MAX = 18000, SG_PX_PER_SEC = 70, SG_DB_MIN = -90, SG_DB_RANGE = 75

/** Разбирает 'rgb(r,g,b)' / '#rrggbb' в тройку; запасной цвет — зелёный. */
function parseColor(c: string): [number, number, number] {
  const m = /rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/.exec(c)
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3])]
  const h = /^#([0-9a-f]{6})$/i.exec(c)
  if (h) return [parseInt(h[1].slice(0, 2), 16), parseInt(h[1].slice(2, 4), 16), parseInt(h[1].slice(4, 6), 16)]
  return [52, 211, 153]
}

/** Цветовая шкала 256 ступеней: фон → глубокий акцент → акцент → светлый. Следует теме. */
function buildLut(): Uint8ClampedArray {
  const bg = C.bg.split(',').map(Number) as [number, number, number]
  const deep = parseColor(C.emDeep), main = parseColor(C.em), top = parseColor(C.mark)
  const stops: [number, [number, number, number]][] = [[0, bg], [0.35, deep], [0.75, main], [1, top]]
  const lut = new Uint8ClampedArray(256 * 4)
  for (let i = 0; i < 256; i++) {
    const v = i / 255
    let k = 1; while (k < stops.length - 1 && v > stops[k][0]) k++
    const [v0, c0] = stops[k - 1], [v1, c1] = stops[k]
    const t = Math.min(Math.max((v - v0) / (v1 - v0), 0), 1)
    for (let j = 0; j < 3; j++) lut[i * 4 + j] = c0[j] + (c1[j] - c0[j]) * t
    lut[i * 4 + 3] = 255
  }
  return lut
}

/**
 * Спектрограмма: время идёт справа налево, частота — по вертикали (низкие внизу), яркость — уровень.
 * w/h — размер холста в пикселях (рисуем без масштабирования, чтобы сдвиг был точным). Когда звука нет, картинка стоит на месте.
 */
export function drawSpectrogram(ctx: CanvasRenderingContext2D, w: number, h: number, freq: Float32Array | null, binHz: number, now: number, st: SpectrogramState): void {
  const dt = st.last ? Math.min((now - st.last) / 1000, 0.1) : 0
  st.last = now
  if (!freq || w < 2 || h < 2) return
  let peak = -200
  for (let i = 1; i < freq.length; i++) if (freq[i] > peak) peak = freq[i]
  if (peak < SG_DB_MIN + 3) return // тишина или пауза
  st.acc += dt * SG_PX_PER_SEC
  const n = Math.floor(st.acc)
  if (n < 1) return
  st.acc -= n
  const step = Math.min(n, w)

  const rowKey = `${h}|${binHz}|${freq.length}`
  if (st.rowKey !== rowKey || !st.rowBins) {
    st.rowKey = rowKey
    const bins = new Int32Array(h * 2) // для каждой строки диапазон бинов [i0, i1]
    for (let y = 0; y < h; y++) {
      const f0 = SG_F_MIN * Math.pow(SG_F_MAX / SG_F_MIN, (h - 1 - y) / h)
      const f1 = SG_F_MIN * Math.pow(SG_F_MAX / SG_F_MIN, (h - y) / h)
      const i0 = Math.max(1, Math.min(freq.length - 1, Math.floor(f0 / binHz)))
      bins[y * 2] = i0; bins[y * 2 + 1] = Math.min(freq.length - 1, Math.max(i0, Math.ceil(f1 / binHz)))
    }
    st.rowBins = bins
  }
  const lutKey = `${C.bg}|${C.emDeep}|${C.em}|${C.mark}`
  if (st.lutKey !== lutKey || !st.lut) { st.lut = buildLut(); st.lutKey = lutKey }
  if (!st.col || st.col.height !== h || st.col.width !== step) st.col = ctx.createImageData(step, h)

  const rb = st.rowBins, lut = st.lut, px = st.col.data
  for (let y = 0; y < h; y++) {
    let db = -200
    for (let i = rb[y * 2]; i <= rb[y * 2 + 1]; i++) if (freq[i] > db) db = freq[i]
    const idx = Math.min(255, Math.max(0, Math.round(((db - SG_DB_MIN) / SG_DB_RANGE) * 255))) * 4
    for (let x = 0; x < step; x++) { const o = (y * step + x) * 4; px[o] = lut[idx]; px[o + 1] = lut[idx + 1]; px[o + 2] = lut[idx + 2]; px[o + 3] = 255 }
  }
  ctx.globalCompositeOperation = 'copy'
  ctx.drawImage(ctx.canvas, -step, 0)
  ctx.globalCompositeOperation = 'source-over'
  ctx.putImageData(st.col, w - step, 0)
}

/** Фон спектрограммы (до первого звука и после смены размера). */
export function clearSpectrogram(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.fillStyle = `rgb(${C.bg})`; ctx.fillRect(0, 0, w, h)
}

// ---------------------------------------------------------------- история громкости (LUFS)
const LH_MIN = -50, LH_MAX = 0

/** Momentary LUFS за последнюю минуту (справа — сейчас) с отметками −23 (вещание) и −14 (стриминг). */
export function drawLoudnessHistory(ctx: CanvasRenderingContext2D, w: number, h: number, history: readonly number[], len = 600): void {
  ctx.clearRect(0, 0, w, h)
  const y = (v: number) => (1 - (Math.min(Math.max(v, LH_MIN), LH_MAX) - LH_MIN) / (LH_MAX - LH_MIN)) * h
  ctx.font = '10px system-ui'; ctx.textAlign = 'left'
  for (const [v, label] of [[-14, '−14'], [-23, '−23'], [-40, '−40']] as const) {
    ctx.fillStyle = C.grid; ctx.fillRect(0, y(v), w, 1)
    ctx.fillStyle = C.text; ctx.fillText(label, 3, y(v) - 2)
  }
  if (history.length < 2) return
  const x = (i: number) => w - (history.length - 1 - i) * (w / len)
  ctx.beginPath()
  let started = false
  history.forEach((v, i) => {
    if (!Number.isFinite(v)) { started = false; return } // тишина — разрыв линии
    if (!started) { ctx.moveTo(x(i), y(v)); started = true } else ctx.lineTo(x(i), y(v))
  })
  ctx.strokeStyle = C.em; ctx.lineWidth = 1.5; ctx.lineJoin = 'round'; ctx.stroke()
}
