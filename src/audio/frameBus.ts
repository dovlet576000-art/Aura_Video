/** Один общий цикл чтения анализатора на все визуализаторы (иначе сглаживание спектра «ломается» от лишних вызовов). */
import { getEngine } from './AudioEngine'
import type { StereoFrame } from './AudioAnalyzer'
import type { LufsReading } from './lufs'

export interface VisualFrame {
  now: number
  spectrum: Float32Array | null
  wave: Float32Array | null
  stereo: StereoFrame | null
  binHz: number
  limiterReduction: number
  /** Текущая компенсация громкости, дБ */
  loudnessCompDb: number
  /** Громкость LUFS; null, пока измеритель не создан */
  lufs: LufsReading | null
}
type Subscriber = (f: VisualFrame) => void

const subs = new Set<Subscriber>()
let raf = 0

function tick(now: number): void {
  const engine = getEngine()
  const an = engine.getAnalyzer()
  const frame: VisualFrame = {
    now,
    spectrum: an ? an.readSpectrum() : null,
    wave: an ? an.readWaveform() : null,
    stereo: an ? an.readStereo() : null,
    binHz: an?.binHz ?? 1,
    limiterReduction: engine.getGraph()?.limiterReduction ?? 0,
    loudnessCompDb: engine.getCompensationDb(),
    lufs: engine.getLufs()
  }
  subs.forEach(s => s(frame))
  raf = requestAnimationFrame(tick)
}

export function subscribeFrames(cb: Subscriber): () => void {
  subs.add(cb)
  if (!raf) raf = requestAnimationFrame(tick)
  return () => {
    subs.delete(cb)
    if (subs.size === 0 && raf) { cancelAnimationFrame(raf); raf = 0 }
  }
}
