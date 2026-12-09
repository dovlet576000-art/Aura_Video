/** Цветокоррекция картинки видео: яркость, контраст, насыщенность (CSS-фильтр на <video>, на звук не влияет). */

export interface VideoLook { brightness: number; contrast: number; saturation: number }
export interface LookPreset { id: string; label: string; look: VideoLook }

/** Значения в процентах: 100 — без изменений. */
export const LOOK_ORIGINAL: VideoLook = { brightness: 100, contrast: 100, saturation: 100 }
export const LOOK_PRESETS: LookPreset[] = [
  { id: 'original', label: 'Оригинал', look: LOOK_ORIGINAL },
  { id: 'film', label: 'Фильм', look: { brightness: 104, contrast: 110, saturation: 122 } },
  { id: 'clip', label: 'Клип', look: { brightness: 108, contrast: 116, saturation: 145 } },
  { id: 'bright', label: 'Ярко', look: { brightness: 120, contrast: 108, saturation: 130 } }
]
export const LOOK_DEFAULT: VideoLook = LOOK_PRESETS[1].look
export const LOOK_RANGE = {
  brightness: { min: 70, max: 150 },
  contrast: { min: 70, max: 150 },
  saturation: { min: 0, max: 200 }
} as const

const KEY = 'aura-video-look'
const clamp = (v: unknown, min: number, max: number, def: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : def

export function sanitizeLook(raw: unknown, def: VideoLook = LOOK_DEFAULT): VideoLook {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  return {
    brightness: clamp(r.brightness, LOOK_RANGE.brightness.min, LOOK_RANGE.brightness.max, def.brightness),
    contrast: clamp(r.contrast, LOOK_RANGE.contrast.min, LOOK_RANGE.contrast.max, def.contrast),
    saturation: clamp(r.saturation, LOOK_RANGE.saturation.min, LOOK_RANGE.saturation.max, def.saturation)
  }
}

/** CSS-строка фильтра; для «Оригинала» — 'none', чтобы не включать лишний проход GPU. */
export function lookToFilter(l: VideoLook): string {
  if (l.brightness === 100 && l.contrast === 100 && l.saturation === 100) return 'none'
  return `brightness(${l.brightness}%) contrast(${l.contrast}%) saturate(${l.saturation}%)`
}
export const sameLook = (a: VideoLook, b: VideoLook): boolean => a.brightness === b.brightness && a.contrast === b.contrast && a.saturation === b.saturation

// ---- общее хранилище: меню настроек и сцена видео видят одно и то же значение ----
function read(): VideoLook {
  try { const s = localStorage.getItem(KEY); return s ? sanitizeLook(JSON.parse(s)) : LOOK_DEFAULT } catch { return LOOK_DEFAULT }
}
let current: VideoLook = read()
const listeners = new Set<() => void>()
export function setVideoLook(next: VideoLook): void {
  current = sanitizeLook(next)
  try { localStorage.setItem(KEY, JSON.stringify(current)) } catch { /* хранилище недоступно */ }
  listeners.forEach(f => f())
}
export const getVideoLook = (): VideoLook => current
export const subscribeVideoLook = (f: () => void): (() => void) => { listeners.add(f); return () => { listeners.delete(f) } }
